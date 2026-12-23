import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { App } from "../src/app";
import { UserRepository } from "../src/users/user.repository";
import { signTestToken, TEST_DEMO_PASSWORD, TEST_JWT_SECRET } from "./helpers";

setupExpressoTSMatchers();

describe("JWT_SECRET", () => {
    it.each([
        ["missing", ""],
        ["the .env.example placeholder", "replace-me"],
        ["31 bytes long", "x".repeat(31)],
    ])("stops the start when it is %s", async (_case, JWT_SECRET) => {
        await expect(
            createTestApp(App, { env: { JWT_SECRET } }),
        ).rejects.toThrow(
            "Set JWT_SECRET to a random value of at least 32 bytes",
        );
    });
});

describe("DEMO_PASSWORD", () => {
    it("creates no demo account when it is missing", () => {
        delete process.env.DEMO_PASSWORD;

        expect(
            new UserRepository().findByEmail("demo@expressots.dev"),
        ).toBeUndefined();
    });
});

describe("Authentication", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: {
                NODE_ENV: "test",
                JWT_SECRET: TEST_JWT_SECRET,
                DEMO_PASSWORD: TEST_DEMO_PASSWORD,
            },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("rejects unauthenticated requests to /users/me", async () => {
        await testApp.request.get("/api/users/me").expectStatus(401).execute();
    });

    it("accepts a valid bearer token", async () => {
        const token = signTestToken({ id: "u1", roles: ["user"] });

        await testApp.request
            .get("/api/users/me")
            .set("Authorization", `Bearer ${token}`)
            .expectStatus(200)
            .expectBodyPath("id", "u1")
            .execute();
    });

    it.each([
        ["for refreshing", "refresh"],
        ["that does not say what it is for", ""],
    ])("refuses a token %s", async (_case, audience) => {
        const token = signTestToken({ id: "u1" }, audience);

        await testApp.request
            .get("/api/users/me")
            .set("Authorization", `Bearer ${token}`)
            .expectStatus(401)
            .execute();
    });

    it("logs in, and only the access token signs the caller in", async () => {
        const response = await testApp.request
            .post("/api/auth/login")
            .send({
                email: "demo@expressots.dev",
                password: TEST_DEMO_PASSWORD,
            })
            .expectStatus(201)
            .execute();

        for (const [token, status] of [
            [response.body.accessToken, 200],
            [response.body.refreshToken, 401],
        ]) {
            await testApp.request
                .get("/api/users/me")
                .set("Authorization", `Bearer ${token}`)
                .expectStatus(status)
                .execute();
        }
    });
});
