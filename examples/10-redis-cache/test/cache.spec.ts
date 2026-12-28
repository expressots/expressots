import { randomUUID } from "node:crypto";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { ENV, env } from "../src/env";
import { CacheProvider, MAX_ENTRIES } from "../src/providers/cache.provider";

/** The application with this Redis, or in memory, whatever the shell sets. */
const start = (REDIS_URL?: string): Promise<TestAppResult> =>
    createTestApp(app, {
        mockProviders: [{ provide: ENV, useValue: { ...env, REDIS_URL } }],
    });

let log: jest.SpyInstance;
beforeEach(() => {
    log = jest.spyOn(console, "log").mockImplementation();
});
afterEach(() => jest.restoreAllMocks());

describe("in memory", () => {
    let test: TestAppResult;
    beforeEach(async () => {
        test = await start();
    });
    afterEach(() => test.cleanup());

    it("says so in the log and in the health check", async () => {
        expect(log).toHaveBeenCalledWith(
            "Cache: in memory, REDIS_URL is not set",
        );
        await test.request
            .get("/api/health")
            .expectStatus(200)
            .expectBody({
                status: "ok",
                cache: { mode: "memory", healthy: true },
            })
            .execute();
    });

    it("stores a value and reads it back", async () => {
        await test.request
            .post("/api/cache/greeting")
            .send({ value: "hello" })
            .expectStatus(201)
            .expectBody({ key: "greeting", stored: true, ttlSeconds: 300 })
            .execute();
        await test.request
            .get("/api/cache/greeting")
            .expectStatus(200)
            .expectBody({ key: "greeting", value: "hello", mode: "memory" })
            .execute();
    });

    it("answers 404 for a key it does not have", async () => {
        await test.request
            .get("/api/cache/missing")
            .expectStatus(404)
            .execute();
    });

    it.each([
        ["no body", undefined],
        ["a value that is no string", { value: { a: 1 } }],
        ["a value that is too long", { value: "x".repeat(10_001) }],
        ["a lifetime that is no number", { value: "a", ttlSeconds: "5" }],
        ["a lifetime of 0", { value: "a", ttlSeconds: 0 }],
        ["a lifetime of more than a day", { value: "a", ttlSeconds: 86_401 }],
        ["a field it does not know", { value: "a", ttl: 5 }],
    ])("answers 400 to %s, and stores nothing", async (_case, body) => {
        await test.request
            .post("/api/cache/refused")
            .send(body)
            .expectStatus(400)
            .execute();
        await test.request
            .get("/api/cache/refused")
            .expectStatus(404)
            .execute();
    });

    it("refuses a key that is too long or has other characters", async () => {
        for (const key of ["x".repeat(101), "a%20b"])
            await test.request
                .get(`/api/cache/${key}`)
                .expectStatus(400)
                .execute();
    });

    it("forgets an entry when its time is over", async () => {
        const cache = test.app.get(CacheProvider);
        await cache.set("short", "value", 60);
        expect(await cache.get("short")).toBe("value");
        const later = Date.now() + 60_000;
        jest.spyOn(Date, "now").mockReturnValue(later);
        expect(await cache.get("short")).toBeNull();
    });

    it("drops the oldest entry when it is full", async () => {
        const cache = test.app.get(CacheProvider);
        for (let i = 0; i <= MAX_ENTRIES; i++)
            await cache.set(`key-${i}`, "value", 60);
        expect(await cache.get("key-0")).toBeNull();
        expect(await cache.get("key-1")).toBe("value");
        expect(await cache.get(`key-${MAX_ENTRIES}`)).toBe("value");
    });
});

it("does not start when REDIS_URL names a Redis that is not there", async () => {
    const error = jest.spyOn(console, "error").mockImplementation();
    await expect(start("redis://127.0.0.1:1")).rejects.toThrow();
    expect(error).toHaveBeenCalledWith(
        "Redis:",
        expect.stringContaining("ECONNREFUSED"),
    );
});

// Runs only when you name a Redis for it.
const { TEST_REDIS_URL } = process.env;
(TEST_REDIS_URL ? it : it.skip)("stores in Redis", async () => {
    const test = await start(TEST_REDIS_URL);
    try {
        expect(log).toHaveBeenCalledWith("Cache: Redis");
        const path = `/api/cache/${randomUUID()}`;
        await test.request.get(path).expectStatus(404).execute();
        await test.request
            .post(path)
            .send({ value: "hello", ttlSeconds: 5 })
            .expectStatus(201)
            .execute();
        await test.request
            .get(path)
            .expectStatus(200)
            .expectBody({ value: "hello", mode: "redis" })
            .execute();
    } finally {
        await test.cleanup();
    }
});
