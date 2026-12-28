import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { app } from "../src/app";
import { JwtAuthenticator } from "../src/auth/jwt.authenticator";
import { ENV, env } from "../src/env";
import { UserRepository, type User } from "../src/users/user.repository";

let test: TestAppResult;
let admin: string;
let viewer: string;
beforeAll(async () => {
    test = await createTestApp(app);
    admin = tokenOf("admin@expressots.dev");
    viewer = tokenOf("viewer@expressots.dev");
});
afterAll(() => test.cleanup());

function tokenOf(email: string): string {
    const user = test.app.get(UserRepository).findByEmail(email) as User;
    return test.app.get(JwtAuthenticator).sign(user);
}
const get = (path: string, token: string) => test.request.get(path).auth(token);
const rename = (id: string, token: string, body: object) =>
    test.request.patch(`/api/documents/${id}`).auth(token).send(body).execute();

describe("without a valid token", () => {
    it.each(["/api/admin/dashboard", "/api/documents"])(
        "%s answers 401",
        async (path) => {
            await test.request
                .get(path)
                .expectStatus(401)
                .expectHeader("www-authenticate", "Bearer")
                .execute();
        },
    );

    // 02-jwt-authentication tests every way in which a token can be wrong.
    it.each<[string, jwt.SignOptions, string]>([
        ["for something else", { audience: "password-reset" }, env.JWT_SECRET],
        ["that has expired", { expiresIn: -1 }, env.JWT_SECRET],
        ["that is not signed", { algorithm: "none" }, ""],
    ])("a token %s answers 401", async (_case, options, secret) => {
        const token = jwt.sign({}, secret, {
            subject: "admin1",
            audience: "access",
            ...options,
        });
        await get("/api/admin/dashboard", token).expectStatus(401).execute();
    });

    it("there are no demo accounts without DEMO_PASSWORD", async () => {
        const other = await createTestApp(app, {
            mockProviders: [
                {
                    provide: ENV,
                    useValue: { ...env, DEMO_PASSWORD: undefined },
                },
            ],
        });
        const users = other.app.get(UserRepository);
        expect(users.findByEmail("admin@expressots.dev")).toBe(undefined);
        await other.cleanup();
    });
});

describe("sign-in", () => {
    const login = (email: string, password?: string) =>
        test.request
            .post("/api/auth/login")
            .send({ email, password })
            .execute();

    it("answers with a token that works", async () => {
        const { status, body } = await login(
            "admin@expressots.dev",
            env.DEMO_PASSWORD,
        );
        expect(status).toBe(200);
        await get("/api/admin/dashboard", body.accessToken)
            .expectStatus(200)
            .execute();
    });

    it("takes the address in capital letters too", async () => {
        const { status } = await login(
            "Admin@ExpressoTS.dev",
            env.DEMO_PASSWORD,
        );
        expect(status).toBe(200);
    });

    it("answers 400 to an address of more than 254 characters", async () => {
        expect((await login("a".repeat(254), "wrong")).status).toBe(401);
        expect((await login("a".repeat(255), "wrong")).status).toBe(400);
    });

    it("answers a wrong password and an unknown address alike", async () => {
        const scrypt = jest.spyOn(crypto, "scrypt");
        const wrong = await login("admin@expressots.dev", "wrong");
        const unknown = await login("nobody@expressots.dev", "wrong");

        expect(wrong.status).toBe(401);
        expect([unknown.status, unknown.body]).toEqual([401, wrong.body]);
        // The same work for both: one scrypt each, with equal parameters.
        const costs = scrypt.mock.calls.map(([, , , options]) => options);
        const cost = expect.objectContaining({ N: 32768, r: 8, p: 3 });
        expect(costs).toEqual([cost, cost]);
        scrypt.mockRestore();
    });
});

describe("a role", () => {
    it("opens the dashboard to an admin", async () => {
        await get("/api/admin/dashboard", admin).expectStatus(200).execute();
    });

    it("is needed, and the refusal does not name it", async () => {
        const { body } = await get("/api/admin/dashboard", viewer)
            .expectStatus(403)
            .expectHeader("cache-control", "no-store")
            .execute();
        expect(JSON.stringify(body)).not.toMatch(/admin"|role/i);
    });
});

describe("a permission", () => {
    it("lists the documents", async () => {
        await get("/api/documents", admin)
            .expectStatus(200)
            .expectBodyPath("documents.0.id", "doc1")
            .execute();
    });

    it("is needed, and the refusal does not name it", async () => {
        const { body } = await get("/api/documents", viewer)
            .expectStatus(403)
            .execute();
        expect(JSON.stringify(body)).not.toContain("documents:read");
    });
});

describe("ownership", () => {
    it("lets the owner rename a document", async () => {
        const { status, body } = await rename("doc1", viewer, { title: "New" });
        expect([status, body]).toEqual([200, { id: "doc1", title: "New" }]);
    });

    it("answers alike for somebody else's document and none", async () => {
        const theirs = await rename("doc1", admin, { title: "Mine" });
        const none = await rename("doc2", admin, { title: "Mine" });
        const detail = "No such document";
        expect([theirs.status, theirs.body.detail]).toEqual([404, detail]);
        expect([none.status, none.body.detail]).toEqual([404, detail]);
    });

    it("is checked after the body", async () => {
        const { status } = await rename("doc1", admin, { title: "" });
        expect(status).toBe(400);
    });
});
