import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

let test: TestAppResult;
beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

it("answers GET / and GET /health", async () => {
    await test.request
        .get("/api")
        .expectStatus(200)
        .expectBodyPath("example", "15-openapi-studio")
        .execute();
    await test.request
        .get("/api/health")
        .expectStatus(200)
        .expectBodyPath("status", "ok")
        .execute();
});

it("greets in the language asked for, English without one", async () => {
    const greet = (path: string) => test.request.get(`/api/greetings/${path}`);
    await greet("Ada").expectBody({ greeting: "Hello, Ada!" }).execute();
    await greet("Ada?language=pt")
        .expectBody({ greeting: "Olá, Ada!" })
        .execute();
    await greet("Ada?language=xx")
        .expectStatus(400)
        .expectBodyPath("errorCode", "EXP3003")
        .execute();
});

it("echoes a message, and refuses any other body", async () => {
    const echo = (body: object) => test.request.post("/api/echo").send(body);
    await echo({ message: "hello studio" })
        .expectStatus(201)
        .expectBody({ echoed: { message: "hello studio" } })
        .execute();
    for (const bad of [{}, { message: "" }, { message: "a", more: 1 }])
        await echo(bad).expectStatus(400).execute();
});

it("writes a document with every route and its schemas", () => {
    const folder = mkdtempSync(join(tmpdir(), "openapi-"));
    try {
        const out = join(folder, "openapi.json");
        const cli = require.resolve("@expressots/cli/bin/cli.js");
        execFileSync(process.execPath, [cli, "openapi", "--out", out]);
        const { paths } = JSON.parse(readFileSync(out, "utf8"));
        expect(Object.keys(paths).sort()).toEqual([
            "/api",
            "/api/echo",
            "/api/greetings/{name}",
            "/api/health",
        ]);
        expect(paths["/api/echo"].post.requestBody.required).toBe(true);
        expect(
            paths["/api/greetings/{name}"].get.parameters.map(
                (parameter: { name: string }) => parameter.name,
            ),
        ).toEqual(["name", "language"]);
    } finally {
        rmSync(folder, { recursive: true });
    }
}, 30_000);
