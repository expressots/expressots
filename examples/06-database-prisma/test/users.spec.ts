import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { App } from "../src/app";

setupExpressoTSMatchers();

const databaseUrl = process.env.DATABASE_URL;

describe("Users API (prisma)", () => {
    let testApp: TestAppResult | undefined;

    beforeAll(async () => {
        if (!databaseUrl) {
            return;
        }

        testApp = await createTestApp(App, {
            env: {
                NODE_ENV: "test",
                DATABASE_URL: databaseUrl,
            },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp?.cleanup();
    });

    it("creates and lists users when DATABASE_URL is set", async () => {
        if (!databaseUrl || !testApp) {
            return;
        }

        const email = `prisma-${Date.now()}@example.com`;
        const created = await testApp.request
            .post("/api/users")
            .send({ email, name: "Prisma User" })
            .expectStatus(201)
            .execute();

        expect(created.body.email).toBe(email);

        const list = await testApp.request
            .get("/api/users")
            .expectStatus(200)
            .execute();
        expect(Array.isArray(list.body)).toBe(true);
    });

    it("gives an address to one of two requests sent together, and answers 409 to the other", async () => {
        if (!testApp) {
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

    it("skips when DATABASE_URL is not set", () => {
        if (databaseUrl) {
            expect(testApp).toBeDefined();
            return;
        }

        expect(databaseUrl).toBeUndefined();
    });
});
