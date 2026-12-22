import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { App } from "../src/app";
import { signTestToken, TEST_JWT_SECRET } from "./helpers";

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

describe("RBAC authorization", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: {
                NODE_ENV: "test",
                JWT_SECRET: TEST_JWT_SECRET,
            },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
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
