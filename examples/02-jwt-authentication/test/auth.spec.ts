import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import bcrypt from "bcryptjs";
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
        ["with another audience", "password-reset"],
        ["that does not say what it is for", ""],
    ])("refuses a token %s", async (_case, audience) => {
        const token = signTestToken({ id: "u1" }, audience);

        await testApp.request
            .get("/api/users/me")
            .set("Authorization", `Bearer ${token}`)
            .expectStatus(401)
            .execute();
    });

    it("logs in with 200 and an access token, and nothing else", async () => {
        const response = await login("demo@expressots.dev", TEST_DEMO_PASSWORD);

        expect(response.status).toBe(200);
        expect(Object.keys(response.body)).toEqual(["accessToken"]);
        await testApp.request
            .get("/api/users/me")
            .set("Authorization", `Bearer ${response.body.accessToken}`)
            .expectStatus(200)
            .expectBodyPath("email", "demo@expressots.dev")
            .execute();
    });

    it("answers an unknown address and a wrong password alike", async () => {
        const compare = jest.spyOn(bcrypt, "compare");
        const wrongPassword = await login("demo@expressots.dev", "wrong");
        const unknown = await login("nobody@expressots.dev", "wrong");

        expect(wrongPassword.status).toBe(401);
        expect(wrongPassword.body).toMatchObject({
            title: "Unauthorized",
            detail: "Invalid credentials",
        });
        expect(unknown.status).toBe(401);
        expect(unknown.body).toEqual(wrongPassword.body);
        // The same work for both: one comparison, against a hash of equal cost.
        const costs = compare.mock.calls.map(([, hash]) =>
            bcrypt.getRounds(hash),
        );
        expect(costs).toEqual([10, 10]);
    });

    it.each(["login", "register"])(
        "answers 400 when %s gets no password, for any address",
        async (route) => {
            const answers: Array<string> = [];
            for (const email of ["demo@expressots.dev", "no@expressots.dev"]) {
                const { status, body } = await testApp.request
                    .post(`/api/auth/${route}`)
                    .send({ email })
                    .execute();
                answers.push(JSON.stringify({ status, body }));
            }

            expect(answers[0]).toContain('"status":400');
            expect(answers[1]).toBe(answers[0]);
        },
    );

    function login(email: string, password: string) {
        return testApp.request
            .post("/api/auth/login")
            .send({ email, password })
            .execute();
    }
});
