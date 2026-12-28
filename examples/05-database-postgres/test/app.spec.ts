import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { DatabaseError } from "pg";
import { app } from "../src/app";
import { ENV, env } from "../src/env";
import { PostgresProvider } from "../src/providers/postgres.provider";

const ALICE = { email: "alice@example.com", name: "Alice" };

describe("the application without a database", () => {
    const query = jest.fn();
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app, {
            mockProviders: [{ provide: PostgresProvider, useValue: { query } }],
        });
    });
    beforeEach(() => query.mockReset());
    afterAll(() => test.cleanup());

    const create = (body: object) => test.request.post("/api/users").send(body);

    const failWith = (code: string) =>
        query.mockRejectedValueOnce(
            Object.assign(
                new DatabaseError('violates "users_email_key"', 0, "error"),
                { code },
            ),
        );

    it("sends values as parameters, and only the fields of the schema", async () => {
        query.mockResolvedValueOnce([ALICE]);
        await create({ ...ALICE, id: "mine" })
            .expectStatus(201)
            .execute();
        expect(query).toHaveBeenCalledWith(
            expect.stringContaining("VALUES ($1, $2)"),
            [ALICE.email, ALICE.name],
        );
    });

    it("stores the address in small letters, and the name as it is", async () => {
        query.mockResolvedValueOnce([ALICE]);
        await create({ email: "Alice@Example.COM", name: "Alice 🚀" })
            .expectStatus(201)
            .execute();
        expect(query).toHaveBeenCalledWith(expect.any(String), [
            ALICE.email,
            "Alice 🚀",
        ]);
    });

    it("answers 409 for a unique violation, and does not quote it", async () => {
        failWith("23505");
        const { body } = await create(ALICE).expectStatus(409).execute();
        expect(body.detail).toBe("Email already registered");
        expect(JSON.stringify(body)).not.toContain("users_email_key");
    });

    it("answers 500 for any other error of the database", async () => {
        failWith("57014");
        await create(ALICE).expectStatus(500).execute();
    });

    it("answers 400 before it asks the database", async () => {
        const long = `a@${`${"a".repeat(60)}.`.repeat(5)}com`;
        await create({ ...ALICE, email: long })
            .expectStatus(400)
            .execute();
        await create({ email: "no", name: "" }).expectStatus(400).execute();
        for (const name of ["a\0b", "\ud800"])
            await create({ ...ALICE, name })
                .expectStatus(400)
                .execute();
        await test.request.get("/api/users/1").expectStatus(400).execute();
        expect(query).not.toHaveBeenCalled();
    });

    it("does not start when the database is down", async () => {
        const down = { ...env, DB_HOST: "127.0.0.1", DB_PORT: 1 };
        await expect(
            createTestApp(app, {
                mockProviders: [{ provide: ENV, useValue: down }],
            }),
        ).rejects.toThrow("ECONNREFUSED");
    });
});
