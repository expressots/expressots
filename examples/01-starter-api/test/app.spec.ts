import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

let test: TestAppResult;
beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

it("welcomes the caller", async () => {
    await test.request
        .get("/api")
        .expectStatus(200)
        .expectHeader("x-content-type-options", "nosniff")
        .expectBodyPath("example", "01-starter-api")
        .execute();
});

it("says that it is healthy", async () => {
    await test.request
        .get("/api/health")
        .expectStatus(200)
        .expectBodyPath("status", "ok")
        .execute();
});

it("answers 404 where there is no route", async () => {
    await test.request.get("/api/nothing").expectStatus(404).execute();
});
