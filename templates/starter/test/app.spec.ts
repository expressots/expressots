import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { env } from "../src/env";

// jest.config.ts makes new tokens for each run.
const { ADMIN_TOKEN: ADMIN, MEMBER_TOKEN: MEMBER } = env;

describe("the application", () => {
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app);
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

    it("refuses a token that is not one of the two, and another scheme", async () => {
        for (const header of [
            "Bearer replace-me",
            `Bearer ${"x".repeat(ADMIN.length)}`,
            `Basic ${ADMIN}`,
        ]) {
            await test.request
                .get("/api/users")
                .set("authorization", header)
                .expectStatus(401)
                .execute();
        }
    });

    it.each(["ADMIN_TOKEN", "MEMBER_TOKEN"])(
        "does not start when %s is empty or short",
        (name) => {
            const given = process.env[name];
            try {
                for (const bad of ["", "replace-me"]) {
                    process.env[name] = bad;
                    jest.isolateModules(() => {
                        expect(() => require("../src/app")).toThrow(
                            new RegExp(`${name} is .*EXP4008`, "s"),
                        );
                    });
                }
            } finally {
                process.env[name] = given;
            }
        },
    );

    it("does not start when both tokens are the same", () => {
        const given = process.env.MEMBER_TOKEN;
        try {
            process.env.MEMBER_TOKEN = ADMIN;
            jest.isolateModules(() => {
                expect(() => require("../src/app")).toThrow(
                    /MEMBER_TOKEN is not valid.*EXP4008/s,
                );
            });
        } finally {
            process.env.MEMBER_TOKEN = given;
        }
    });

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

        // With defer the answer does not wait for a handler's timer or I/O:
        // give one that has some the time to finish.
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
        // Gone: finding it and deleting it again answer the same.
        for (const again of [test.request.get(path), test.request.delete(path)])
            await again
                .auth(ADMIN)
                .expectStatus(404)
                .expectBodyPath("detail", `No user has id ${user.id}`)
                .execute();
    });

    it("describes itself: public routes, guards and who needs whom", () => {
        const { routes, edges } = app.describe();
        const open = routes
            .filter((route) => route.public || route.guards.length === 0)
            .map((route) => `${route.method} ${route.path}`);
        expect(open).toContain("GET /api/health");
        // Fails when one of these opens to everyone. Your own public routes
        // are fine; add the ones that must stay closed.
        const closed = [
            "GET /api/users",
            "GET /api/users/:id",
            "POST /api/users",
            "DELETE /api/users/:id",
            "GET /api/admin/audit",
            "GET /api/admin/metrics",
        ];
        expect(closed.filter((route) => open.includes(route))).toEqual([]);
        expect(
            routes.find(
                ({ method, path }) =>
                    method === "DELETE" && path === "/api/users/:id",
            )?.guards,
        ).toEqual(["requireAuth", "requireRoles(admin)"]);
        expect(edges).toEqual(
            expect.arrayContaining([
                { from: "UserController", to: "UserRepository" },
                { from: "UserController", to: "CreateUserUseCase" },
                { from: "CreateUserUseCase", to: "UserRepository" },
                { from: "UserCreatedHandler", to: "AuditLogRepository" },
            ]),
        );
    });
});
