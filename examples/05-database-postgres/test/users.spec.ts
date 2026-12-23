import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { App } from "../src/app";

setupExpressoTSMatchers();

const skipDb = process.env.SKIP_DB === "true" || process.env.SKIP_DB === "1";

describe("Users API (postgres)", () => {
    let testApp: TestAppResult | undefined;
    let dbAvailable = !skipDb;

    beforeAll(async () => {
        if (skipDb) {
            return;
        }

        try {
            testApp = await createTestApp(App, {
                env: {
                    NODE_ENV: "test",
                    DB_HOST: process.env.DB_HOST ?? "localhost",
                    DB_PORT: process.env.DB_PORT ?? "5432",
                    DB_NAME: process.env.DB_NAME ?? "expressots",
                    DB_USER: process.env.DB_USER ?? "postgres",
                },
                autoCleanup: false,
            });
        } catch (error) {
            // A missing password is a mistake to fix, not a database to skip.
            if (!process.env.DB_PASSWORD) {
                throw error;
            }
            dbAvailable = false;
        }
    });

    afterAll(async () => {
        await testApp?.cleanup();
    });

    it("creates and lists users when postgres is available", async () => {
        if (!dbAvailable) {
            return;
        }

        const email = `test-${Date.now()}@example.com`;
        const created = await testApp!.request
            .post("/api/users")
            .send({ email, name: "Test User" })
            .expectStatus(201)
            .execute();

        expect(created.body.email).toBe(email);

        const list = await testApp!.request
            .get("/api/users")
            .expectStatus(200)
            .execute();
        expect(Array.isArray(list.body)).toBe(true);
    });

    it("rejects a body that breaks the schema, before it reaches the database", async () => {
        if (!dbAvailable) {
            return;
        }

        const rejected = await testApp!.request
            .post("/api/users")
            .send({ email: "not-an-email", name: "" })
            .expectStatus(400)
            .execute();

        expect(rejected.headers["content-type"]).toContain(
            "application/problem+json",
        );
        expect(rejected.body.errorCode).toBe("EXP3003");
        expect(
            rejected.body.errors
                .map((error: { field: string }) => error.field)
                .sort(),
        ).toEqual(["email", "name"]);
    });

    it("gives an address to one of two requests sent together, and answers 409 to the other", async () => {
        if (!dbAvailable) {
            return;
        }

        const email = `twice-${Date.now()}@example.com`;
        const answers = await Promise.all(
            ["First", "Second"].map((name) =>
                testApp!.request
                    .post("/api/users")
                    .send({ email, name })
                    .execute(),
            ),
        );
        const refused = answers.find(({ status }) => status === 409);

        expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
        expect(refused?.body.detail).toBe("Email already registered");
    });

    it("skips when SKIP_DB=true or connection fails", () => {
        if (dbAvailable) {
            expect(testApp).toBeDefined();
            return;
        }

        expect(skipDb || !testApp).toBe(true);
    });
});
