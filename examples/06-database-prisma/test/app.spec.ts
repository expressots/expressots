import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { Prisma } from "@prisma/client";
import { app } from "../src/app";
import { ENV, env } from "../src/env";
import { PrismaProvider } from "../src/providers/prisma.provider";

const ALICE = { email: "alice@example.com", name: "Alice" };

describe("the application without a database", () => {
    const user = { create: jest.fn(), findUnique: jest.fn() };
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app, {
            mockProviders: [
                { provide: PrismaProvider, useValue: { client: { user } } },
            ],
        });
    });
    beforeEach(() => jest.resetAllMocks());
    afterAll(() => test.cleanup());

    const create = (body: object) => test.request.post("/api/users").send(body);

    const failWith = (code: string) =>
        user.create.mockRejectedValueOnce(
            new Prisma.PrismaClientKnownRequestError(
                "Unique constraint failed on the fields: (`email`)",
                { code, clientVersion: "test" },
            ),
        );

    it("stores only the fields of the schema", async () => {
        user.create.mockResolvedValueOnce(ALICE);
        await create({ ...ALICE, id: "mine", createdAt: "2001-01-01" })
            .expectStatus(201)
            .execute();
        expect(user.create).toHaveBeenCalledWith({ data: ALICE });
    });

    it("stores the address in small letters, and the name as it is", async () => {
        user.create.mockResolvedValueOnce(ALICE);
        await create({ email: "Alice@Example.COM", name: "Alice 🚀" })
            .expectStatus(201)
            .execute();
        expect(user.create).toHaveBeenCalledWith({
            data: { email: ALICE.email, name: "Alice 🚀" },
        });
    });

    it("answers 404 where Prisma finds null", async () => {
        user.findUnique.mockResolvedValueOnce(null);
        await test.request
            .get(`/api/users/${crypto.randomUUID()}`)
            .expectStatus(404)
            .execute();
    });

    it("answers 409 for a unique violation, and does not quote it", async () => {
        failWith("P2002");
        const { body } = await create(ALICE).expectStatus(409).execute();
        expect(body.detail).toBe("Email already registered");
        expect(JSON.stringify(body)).not.toContain("constraint");
    });

    it("answers 500 for any other error of the database", async () => {
        failWith("P2024");
        await create(ALICE).expectStatus(500).execute();
    });

    it("answers 400 before it asks the database", async () => {
        await create({ email: "no", name: "" }).expectStatus(400).execute();
        for (const name of ["a\0b", "\ud800"])
            await create({ ...ALICE, name })
                .expectStatus(400)
                .execute();
        await test.request.get("/api/users/1").expectStatus(400).execute();
        expect(user.create).not.toHaveBeenCalled();
        expect(user.findUnique).not.toHaveBeenCalled();
    });

    it("does not start when the database is down", async () => {
        const down = {
            ...env,
            DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none",
        };
        await expect(
            createTestApp(app, {
                mockProviders: [{ provide: ENV, useValue: down }],
            }),
        ).rejects.toThrow("Can't reach database server");
    });
});
