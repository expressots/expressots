import { randomBytes } from "node:crypto";
import { app } from "../src/app";
import { TokenAuthenticator } from "../src/auth/token.authenticator";

// New tokens for each run, set before the first call starts the application.
const adminToken = (process.env.ADMIN_TOKEN = randomBytes(32).toString("hex"));
const memberToken = (process.env.MEMBER_TOKEN =
    randomBytes(32).toString("hex"));
const ADMIN = { authorization: `Bearer ${adminToken}` };
const MEMBER = { authorization: `Bearer ${memberToken}` };

/** Call the application with no server and no port. */
function call(
    path: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<Response> {
    return app.handler(new Request(`http://test/api${path}`, init));
}
const json = (body: unknown, headers: Record<string, string>) => ({
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
});

describe("the v5 preview application", () => {
    it("answers the health check without a token", async () => {
        const response = await call("/health");
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: "ok" });
    });

    it("denies every other route without a token, with 401 and WWW-Authenticate", async () => {
        const response = await call("/users");
        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toBe("Bearer");
        expect(await response.json()).toMatchObject({ errorCode: "EXP2005" });
    });

    it("refuses a token that is not one of the two", async () => {
        for (const token of ["replace-me", "x".repeat(adminToken.length)]) {
            const response = await call("/users", {
                headers: { authorization: `Bearer ${token}` },
            });
            expect(response.status).toBe(401);
        }
    });

    it.each(["ADMIN_TOKEN", "MEMBER_TOKEN"])(
        "does not start when %s is missing or short",
        (name) => {
            const good = process.env[name];
            try {
                for (const bad of [undefined, "", "replace-me"]) {
                    if (bad === undefined) delete process.env[name];
                    else process.env[name] = bad;
                    expect(() => new TokenAuthenticator().bootstrap()).toThrow(
                        `Set ${name} to a random value of at least 32 bytes`,
                    );
                }
            } finally {
                process.env[name] = good;
            }
        },
    );

    it("refuses a member on an admin route with 403", async () => {
        const response = await call("/admin/audit", { headers: MEMBER });
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ errorCode: "EXP2006" });
    });

    it("checks a new user against its schema, naming each field", async () => {
        const response = await call(
            "/users",
            json({ name: "A", email: "nope", role: "admin" }, MEMBER),
        );
        expect(response.status).toBe(400);
        const problem = await response.json();
        expect(problem.errorCode).toBe("EXP3003");
        expect(
            problem.errors
                .map((error: { field: string }) => error.field)
                .sort(),
        ).toEqual(["email", "name", "role"]);
    });

    it("creates a user as a member, and records who did it in the audit trail", async () => {
        const created = await call(
            "/users",
            json({ name: "Grace", email: "grace@example.com" }, MEMBER),
        );
        expect(created.status).toBe(201);
        const user = await created.json();
        expect(user).toMatchObject({ name: "Grace" });

        // The audit handler runs after the response (emit with defer).
        await new Promise((resolve) => setTimeout(resolve, 10));
        const trail = await (
            await call("/admin/audit", { headers: ADMIN })
        ).json();
        expect(trail).toEqual([
            expect.objectContaining({
                detail: `Bo created user ${user.id} (Grace)`,
            }),
        ]);
    });

    it("lets only an administrator delete a user", async () => {
        const created = await (
            await call(
                "/users",
                json({ name: "Linus", email: "linus@example.com" }, ADMIN),
            )
        ).json();
        expect(
            (
                await call(`/users/${created.id}`, {
                    method: "DELETE",
                    headers: MEMBER,
                })
            ).status,
        ).toBe(403);
        expect(
            (
                await call(`/users/${created.id}`, {
                    method: "DELETE",
                    headers: ADMIN,
                })
            ).status,
        ).toBe(204);
        expect(
            (await call(`/users/${created.id}`, { headers: ADMIN })).status,
        ).toBe(404);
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
