import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { app } from "../src/app";
import { ENV, env } from "../src/env";
import { UserRepository } from "../src/users/user.repository";

// jest.config.ts makes a new JWT_SECRET and DEMO_PASSWORD for each run.
const EMAIL = "demo@expressots.dev";
const PASSWORD = env.DEMO_PASSWORD as string;

let test: TestAppResult;
beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

const me = (token: string) => test.request.get("/api/users/me").auth(token);
const post = (route: string, body: object) =>
    test.request.post(`/api/auth/${route}`).send(body).execute();
const login = (email: string, password: string) =>
    post("login", { email, password });

describe("the environment", () => {
    it.each([
        ["missing", ""],
        ["the placeholder of .env.example", "replace-me"],
        ["31 characters long", "x".repeat(31)],
    ])("stops the start when JWT_SECRET is %s", (_case, secret) => {
        const before = process.env.JWT_SECRET;
        process.env.JWT_SECRET = secret;
        try {
            jest.isolateModules(() => {
                expect(() => require("../src/env")).toThrow(/JWT_SECRET/);
            });
        } finally {
            process.env.JWT_SECRET = before;
        }
    });

    it("makes no demo account without DEMO_PASSWORD", async () => {
        const other = await createTestApp(app, {
            mockProviders: [
                {
                    provide: ENV,
                    useValue: { ...env, DEMO_PASSWORD: undefined },
                },
            ],
        });
        expect(other.app.get(UserRepository).findByEmail(EMAIL)).toBe(
            undefined,
        );
        await other.cleanup();
    });
});

describe("the token", () => {
    const sign = (options: jwt.SignOptions, secret = env.JWT_SECRET) =>
        jwt.sign({}, secret, {
            subject: test.app.get(UserRepository).findByEmail(EMAIL)?.id,
            audience: "access",
            expiresIn: "15m",
            ...options,
        });

    it("lets its owner in", async () => {
        const answer = await me(sign({})).expectStatus(200).execute();
        expect(answer.body).toEqual({
            id: expect.any(String),
            email: EMAIL,
            roles: ["user"],
            permissions: ["profile:read"],
        });
    });

    it("is needed", async () => {
        await test.request
            .get("/api/users/me")
            .expectStatus(401)
            .expectHeader("www-authenticate", "Bearer")
            .expectHeader("cache-control", "no-store")
            .execute();
    });

    it.each<[string, () => string]>([
        ["is not a token", () => "nonsense"],
        ["was signed with another secret", () => sign({}, "x".repeat(32))],
        ["is for something else", () => sign({ audience: "password-reset" })],
        ["does not say what it is for", () => sign({ audience: [] })],
        ["has expired", () => sign({ expiresIn: -1 })],
        ["is not signed", () => sign({ algorithm: "none" }, "")],
        ["uses another algorithm", () => sign({ algorithm: "HS512" })],
        ["names nobody we know", () => sign({ subject: "nobody" })],
    ])("is refused when it %s", async (_case, token) => {
        await me(token())
            .expectStatus(401)
            .expectHeader("www-authenticate", "Bearer")
            .execute();
    });
});

describe("sign-in", () => {
    it("answers with a token that works, and nothing else", async () => {
        const { status, body } = await login(EMAIL, PASSWORD);
        expect(status).toBe(200);
        expect(Object.keys(body)).toEqual(["accessToken"]);
        await me(body.accessToken)
            .expectStatus(200)
            .expectBodyPath("email", EMAIL)
            .execute();
    });

    it("answers a wrong password and an unknown address alike", async () => {
        const compare = jest.spyOn(bcrypt, "compare");
        const wrong = await login(EMAIL, "wrong");
        const unknown = await login("nobody@expressots.dev", "wrong");

        expect(wrong.status).toBe(401);
        expect(wrong.headers["www-authenticate"]).toBe("Bearer");
        expect(wrong.body).toMatchObject({ detail: "Invalid credentials" });
        expect([unknown.status, unknown.body]).toEqual([401, wrong.body]);
        // The same work for both: one comparison, with a hash of equal cost.
        const costs = compare.mock.calls.map(([, hash]) =>
            bcrypt.getRounds(hash),
        );
        expect(costs).toEqual([10, 10]);
    });

    it.each(["login", "register"])(
        "answers 400 when %s gets no password, for any address",
        async (route) => {
            const known = await post(route, { email: EMAIL });
            const unknown = await post(route, { email: "no@expressots.dev" });
            expect(known.status).toBe(400);
            expect([unknown.status, unknown.body]).toEqual([400, known.body]);
        },
    );

    it("registers an address once", async () => {
        const email = "new@expressots.dev";
        // Sent together: the second must not replace the account of the first.
        const answers = await Promise.all([
            post("register", { email, password: "first" }),
            post("register", { email, password: "second" }),
        ]);
        const statuses = answers.map(({ status }) => status);
        expect([...statuses].sort()).toEqual([201, 409]);

        const logins = [
            (await login(email, "first")).status,
            (await login(email, "second")).status,
        ];
        expect(logins).toEqual(statuses.map((s) => (s === 201 ? 200 : 401)));
    });

    // Last: every test of this file is the same client to the limit.
    it.each(["login", "register"])("limits %s", async (route) => {
        const statuses = new Set<number>();
        for (let i = 0; i < 21; i++)
            statuses.add((await post(route, {})).status);
        expect([...statuses]).toEqual([400, 429]);
    });
});
