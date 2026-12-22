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
            new UserRepository().findByEmail("admin@expressots.dev"),
        ).toBeUndefined();
    });
});

describe("RBAC authorization", () => {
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

    it("logs in with the demo admin account", async () => {
        const response = await testApp.request
            .post("/api/auth/login")
            .send({
                email: "admin@expressots.dev",
                password: TEST_DEMO_PASSWORD,
            })
            .expectStatus(201)
            .execute();

        expect(response.body.accessToken).toBeDefined();
    });

    describe("AdminController @RequireRoles('admin')", () => {
        it("returns 401 without authentication", async () => {
            await testApp.request
                .get("/api/admin/dashboard")
                .expectStatus(401)
                .execute();
        });

        it("returns 403 for authenticated user without admin role", async () => {
            const token = signTestToken({ id: "u1", roles: ["user"] });

            await testApp.request
                .get("/api/admin/dashboard")
                .set("Authorization", `Bearer ${token}`)
                .expectStatus(403)
                .execute();
        });

        it("returns 200 for admin role", async () => {
            const token = signTestToken({
                id: "admin1",
                roles: ["admin"],
                permissions: ["documents:read"],
            });

            await testApp.request
                .get("/api/admin/dashboard")
                .set("Authorization", `Bearer ${token}`)
                .expectStatus(200)
                .expectBodyPath("message", "Admin dashboard")
                .execute();
        });
    });

    describe("DocumentsController @RequirePermissions('documents:read')", () => {
        it("returns 401 without authentication", async () => {
            await testApp.request
                .get("/api/documents")
                .expectStatus(401)
                .execute();
        });

        it("returns 403 without documents:read permission", async () => {
            const token = signTestToken({
                id: "u1",
                roles: ["user"],
                permissions: ["profile:read"],
            });

            await testApp.request
                .get("/api/documents")
                .set("Authorization", `Bearer ${token}`)
                .expectStatus(403)
                .execute();
        });

        it("returns 200 with documents:read permission", async () => {
            const token = signTestToken({
                id: "admin1",
                roles: ["admin"],
                permissions: ["documents:read"],
            });

            await testApp.request
                .get("/api/documents")
                .set("Authorization", `Bearer ${token}`)
                .expectStatus(200)
                .execute();
        });
    });
});
