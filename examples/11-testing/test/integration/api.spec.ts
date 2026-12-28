import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../../src/app";
import { env } from "../../src/env";

// The whole application, in process: no server, no port. Nothing is sent
// before `.execute()`.
let test: TestAppResult;
beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

describe("a public route", () => {
    it.each([
        ["add", 5],
        ["multiply", 6],
    ])("answers %s without a token", async (operation, result) => {
        await test.request
            .get(`/api/calculator/${operation}`)
            .query({ a: 2, b: 3 })
            .expectStatus(200)
            .expectBody({ operation, a: 2, b: 3, result })
            .execute();
    });

    it("refuses a query that is no number", async () => {
        await test.request
            .get("/api/calculator/add")
            .query({ a: "two", b: "" })
            .expectStatus(400)
            .execute();
    });

    it("gives each of 100 callers at once their own answer", async () => {
        const answers = await Promise.all(
            Array.from({ length: 100 }, (_, a) =>
                test.request
                    .get("/api/calculator/add")
                    .query({ a, b: 1 })
                    .execute(),
            ),
        );
        expect(answers.map(({ body }) => body.result)).toEqual(
            Array.from({ length: 100 }, (_, a) => a + 1),
        );
    });
});

describe("a route that needs a caller", () => {
    const sum = { operation: "add", a: 2, b: 3 };

    it("answers 401 without a token, and with a wrong one", async () => {
        await test.request
            .post("/api/history")
            .send(sum)
            .expectStatus(401)
            .expectHeader("www-authenticate", "Bearer")
            .execute();
        await test.request
            .post("/api/history")
            .auth("x".repeat(env.API_TOKEN.length))
            .send(sum)
            .expectStatus(401)
            .execute();
    });

    it("stores for the caller of the token", async () => {
        await test.request
            .post("/api/history")
            .auth(env.API_TOKEN)
            .send(sum)
            .expectStatus(201)
            .expectBody({ ...sum, result: 5, by: "Bo" })
            .execute();
    });

    it("refuses a body, and names each field that is wrong", async () => {
        const { body } = await test.request
            .post("/api/history")
            .auth(env.API_TOKEN)
            .send({ operation: "power", a: "2", b: 3, c: 4 })
            .expectStatus(400)
            .expectBodyPath("errorCode", "EXP3003")
            .execute();
        expect(
            body.errors.map((error: { field: string }) => error.field).sort(),
        ).toEqual(["a", "c", "operation"]);
    });

    it("answers with the status of the service's AppError", async () => {
        await test.request
            .post("/api/history")
            .auth(env.API_TOKEN)
            .send({ operation: "divide", a: 1, b: 0 })
            .expectStatus(422)
            .expectBodyPath("detail", "Division by zero")
            .execute();
    });
});

it("keeps every route closed that is not meant to be public", () => {
    const open = app
        .describe()
        .routes.filter((route) => route.public || route.guards.length === 0)
        .map((route) => `${route.method} ${route.path}`);
    expect(open.sort()).toEqual([
        "GET /api",
        "GET /api/calculator/add",
        "GET /api/calculator/multiply",
        "GET /api/health",
    ]);
});
