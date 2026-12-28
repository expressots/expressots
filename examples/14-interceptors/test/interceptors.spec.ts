import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

let test: TestAppResult;
let log: jest.SpyInstance;

beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

beforeEach(() => {
    log = jest.spyOn(console, "info").mockImplementation();
});
afterEach(() => log.mockRestore());

const lines = (): string[] => log.mock.calls.map(([line]) => line);

it("logs the handler's own line, its time, then the request", async () => {
    await test.request
        .get("/api/demo")
        .expectStatus(200)
        .expectBodyPath("example", "14-interceptors")
        .execute();
    expect(lines()).toEqual([
        "The demo payload is on its way",
        expect.stringMatching(/^DemoController\.demo \d+\.\d\d ms$/),
        expect.stringMatching(/^GET \/api\/demo 200 [\d.]+ ms/),
    ]);
});

it("tells the caller the time", async () => {
    await test.request
        .get("/api/demo")
        .expectHeader("server-timing", /^app;dur=\d+\.\d\d$/)
        .execute();
});

it("logs and times a 404, which has no handler", async () => {
    await test.request
        .get("/api/nope")
        .expectStatus(404)
        .expectHeader("server-timing", /^app;dur=/)
        .execute();
    expect(lines()).toEqual([
        expect.stringMatching(/^GET \/api\/nope 404 [\d.]+ ms/),
    ]);
});
