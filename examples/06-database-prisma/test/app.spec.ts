import {
    createTestApp,
    Logger,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { App } from "../src/app";
import { PrismaProvider } from "../src/providers/prisma.provider";
import { UserRepository } from "../src/users/user.repository";

setupExpressoTSMatchers();

// Needs no database: only the calls that reach one are replaced, so the
// container still creates the controller, the repository and the provider.
describe("The application without a database", () => {
    const connect = jest
        .spyOn(PrismaProvider.prototype, "bootstrap")
        .mockResolvedValue(undefined);
    jest.spyOn(UserRepository.prototype, "list").mockResolvedValue([]);
    const warn = jest.spyOn(Logger.prototype, "warn");
    let insert: jest.SpiedFunction<PrismaProvider["client"]["user"]["create"]>;
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: {
                NODE_ENV: "test",
                DATABASE_URL: "postgresql://nobody@localhost:1/none",
            },
            autoCleanup: false,
        });
        const { client } = testApp.container.get(PrismaProvider);
        insert = jest.spyOn(client.user, "create");
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("starts, registers the provider once, and connects once", () => {
        expect(connect).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalledWith(
            expect.stringContaining("already registered"),
            expect.anything(),
        );
    });

    it("answers a request that goes through the repository", async () => {
        const response = await testApp.request
            .get("/api/users")
            .expectStatus(200)
            .execute();

        expect(response.body).toEqual([]);
    });

    it("creates a user from the fields of the schema only", async () => {
        insert.mockResolvedValueOnce({} as never);

        const response = await create({
            email: "alice@example.com",
            name: "Alice",
            id: "chosen-by-the-caller",
            createdAt: "2001-01-01T00:00:00Z",
        });

        expect(response.status).toBe(201);
        expect(insert).toHaveBeenLastCalledWith({
            data: { email: "alice@example.com", name: "Alice" },
        });
    });

    it("answers 400 with the errors, before it reaches the database", async () => {
        insert.mockClear();

        const response = await create({ email: "not-an-email" });

        expect(response.status).toBe(400);
        expect(response.body.errorCode).toBe("EXP3003");
        expect(
            response.body.errors.map((error: { field: string }) => error.field),
        ).toEqual(["email", "name"]);
        expect(insert).not.toHaveBeenCalled();
    });

    it("answers 409 for a unique violation, and does not quote it", async () => {
        const response = await createWhenPrismaFailsWith("P2002");

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
            title: "Conflict",
            detail: "Email already registered",
        });
        expect(JSON.stringify(response.body)).not.toContain("constraint");
    });

    it("answers 500 for any other error of the database", async () => {
        const response = await createWhenPrismaFailsWith("P2024");

        expect(response.status).toBe(500);
    });

    function createWhenPrismaFailsWith(code: string) {
        insert.mockRejectedValueOnce(
            new Prisma.PrismaClientKnownRequestError(
                "Unique constraint failed on the fields: (`email`)",
                { code, clientVersion: "test" },
            ),
        );
        return create({ email: "alice@example.com", name: "Alice" });
    }

    function create(body: object) {
        return testApp.request.post("/api/users").send(body).execute();
    }
});
