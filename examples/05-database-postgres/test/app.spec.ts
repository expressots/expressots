import {
    createTestApp,
    Logger,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { DatabaseError } from "pg";
import { App } from "../src/app";
import { PostgresProvider } from "../src/providers/postgres.provider";

setupExpressoTSMatchers();

// Needs no database: only the calls that reach one are replaced, so the
// container still creates the controller, the repository and the provider.
describe("The application without a database", () => {
    const connect = jest
        .spyOn(PostgresProvider.prototype, "bootstrap")
        .mockResolvedValue(undefined);
    const query = jest.spyOn(PostgresProvider.prototype, "query");
    const warn = jest.spyOn(Logger.prototype, "warn");
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: { NODE_ENV: "test" },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("registers the provider once, and connects once", () => {
        expect(connect).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalledWith(
            expect.stringContaining("already registered"),
            expect.anything(),
        );
    });

    it("answers 409 for a unique violation, and does not quote it", async () => {
        const response = await createWhenQueryFailsWith("23505");

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
            title: "Conflict",
            detail: "Email already registered",
        });
        expect(JSON.stringify(response.body)).not.toContain("users_email_key");
    });

    it("answers 500 for any other error of the database", async () => {
        const response = await createWhenQueryFailsWith("57014");

        expect(response.status).toBe(500);
    });

    it("answers 400 for an address longer than its column", async () => {
        query.mockClear();
        const domain = `${"a".repeat(60)}.`.repeat(5);

        const response = await create(`a@${domain}com`);

        expect(response.status).toBe(400);
        expect(query).not.toHaveBeenCalled();
    });

    function createWhenQueryFailsWith(code: string) {
        const error = new DatabaseError(
            'duplicate key value violates unique constraint "users_email_key"',
            0,
            "error",
        );
        query.mockRejectedValueOnce(Object.assign(error, { code }));
        return create("alice@example.com");
    }

    function create(email: string) {
        return testApp.request
            .post("/api/users")
            .send({ email, name: "Alice" })
            .execute();
    }
});
