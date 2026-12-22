import { randomBytes } from "node:crypto";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

// New tokens for each run.
const ADMIN = randomBytes(32).toString("hex");
const MEMBER = randomBytes(32).toString("hex");
const env = { ADMIN_TOKEN: ADMIN, MEMBER_TOKEN: MEMBER };

describe("the v5 preview application", () => {
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app, { env, autoCleanup: false });
    });
    afterAll(() => test.cleanup());

    it("answers the health check without a token", async () => {
        const response = await test.request
            .get("/api/health")
            .expectStatus(200)
            .execute();
        expect(response.body).toEqual({ status: "ok" });
    });

    it("denies every other route without a token, with 401 and WWW-Authenticate", async () => {
        await test.request
            .get("/api/users")
            .expectStatus(401)
            .expectHeader("www-authenticate", "Bearer")
            .expectBodyPath("errorCode", "EXP2005")
            .execute();
    });

    it("refuses a token that is not one of the two", async () => {
        for (const token of ["replace-me", "x".repeat(ADMIN.length)]) {
            await test.request
                .get("/api/users")
                .auth(token)
                .expectStatus(401)
                .execute();
        }
    });

    it.each(["ADMIN_TOKEN", "MEMBER_TOKEN"])(
        "does not start when %s is empty or short",
        async (name) => {
            for (const bad of ["", "replace-me"]) {
                await expect(
                    createTestApp(app, { env: { ...env, [name]: bad } }),
                ).rejects.toThrow(
                    `Set ${name} to a random value of at least 32 bytes`,
                );
            }
        },
    );

    it("refuses a member on an admin route with 403", async () => {
        await test.request
            .get("/api/admin/audit")
            .auth(MEMBER)
            .expectStatus(403)
            .expectBodyPath("errorCode", "EXP2006")
            .execute();
    });

    it("checks a new user against its schema, naming each field", async () => {
        const { body } = await test.request
            .post("/api/users")
            .auth(MEMBER)
            .send({ name: "A", email: "nope", role: "admin" })
            .expectStatus(400)
            .expectBodyPath("errorCode", "EXP3003")
            .execute();
        expect(
            body.errors.map((error: { field: string }) => error.field).sort(),
        ).toEqual(["email", "name", "role"]);
    });

    it("creates a user as a member, and records who did it in the audit trail", async () => {
        const { body: user } = await test.request
            .post("/api/users")
            .auth(MEMBER)
            .send({ name: "Grace", email: "grace@example.com" })
            .expectStatus(201)
            .expectBody({ name: "Grace" })
            .execute();

        // The audit handler runs after the response (emit with defer).
        await new Promise((resolve) => setTimeout(resolve, 10));
        const trail = await test.request
            .get("/api/admin/audit")
            .auth(ADMIN)
            .execute();
        expect(trail.body).toEqual([
            expect.objectContaining({
                detail: `Bo created user ${user.id} (Grace)`,
            }),
        ]);
    });

    it("lets only an administrator delete a user", async () => {
        const { body: user } = await test.request
            .post("/api/users")
            .auth(ADMIN)
            .send({ name: "Linus", email: "linus@example.com" })
            .execute();
        const path = `/api/users/${user.id}`;
        await test.request
            .delete(path)
            .auth(MEMBER)
            .expectStatus(403)
            .execute();
        await test.request.delete(path).auth(ADMIN).expectStatus(204).execute();
        await test.request.get(path).auth(ADMIN).expectStatus(404).execute();
    });

    it("describes itself: public routes, guards and who needs whom", () => {
        const { routes, edges } = app.describe();
        expect(
            routes.filter((route) => route.public).map((route) => route.path),
        ).toEqual(["/api/health"]);
        expect(
            routes.find((route) => route.method === "DELETE")?.guards,
        ).toEqual(["requireAuth", "requireRoles(admin)"]);
        expect(edges).toEqual(
            expect.arrayContaining([
                { from: "UserController", to: "CreateUserUseCase" },
                { from: "CreateUserUseCase", to: "UserRepository" },
                { from: "UserCreatedHandler", to: "AuditLogRepository" },
            ]),
        );
    });
});
