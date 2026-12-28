import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo, type Socket } from "node:net";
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

describe("when Redis goes away", () => {
    jest.setTimeout(15_000);

    // Enough of a Redis for the client: it answers every command with `reply`.
    let reply: string | undefined;
    const sockets = new Set<Socket>();
    const listen = (port = 0) =>
        new Promise<ReturnType<typeof createServer>>((resolve) => {
            const server = createServer((socket) => {
                sockets.add(socket.on("error", () => undefined));
                socket.on("data", (data) => {
                    // A command begins with the number of its parts: *2, *5
                    for (const _ of String(data).matchAll(/^\*\d+\r$/gm))
                        if (reply) socket.write(`${reply}\r\n`);
                });
            }).listen(port, "127.0.0.1", () => resolve(server));
        });
    const hangUp = () => {
        for (const socket of sockets) socket.destroy();
        sockets.clear();
    };

    let redis: Awaited<ReturnType<typeof listen>>;
    let port: number;
    let test: TestAppResult;
    let error: jest.SpyInstance;
    beforeEach(async () => {
        error = jest.spyOn(console, "error").mockImplementation();
        reply = "+OK";
        redis = await listen();
        ({ port } = redis.address() as AddressInfo);
        test = await start(`redis://127.0.0.1:${port}`);
    });
    afterEach(async () => {
        await test.cleanup();
        hangUp();
        redis.close();
    });

    const get = () => test.request.get("/api/cache/greeting").execute();
    const set = () =>
        test.request
            .post("/api/cache/greeting")
            .send({ value: "hello" })
            .execute();
    const wait = (ms: number) =>
        new Promise((resolve) => setTimeout(resolve, ms));
    const recovered = async () => {
        while ((await get()).status !== 200) await wait(20);
    };

    it("answers 503, logs one line, and recovers", async () => {
        redis.close();
        hangUp();
        while (!error.mock.calls.length) await wait(10);
        for (let i = 0; i < 10; i++) {
            const { status, body } = i % 2 ? await get() : await set();
            expect([status, body.detail]).toEqual([
                503,
                "The cache is not available",
            ]);
        }
        // Long enough for more than one attempt to connect.
        await wait(300);
        expect(error.mock.calls).toEqual([
            ["Redis:", expect.stringContaining("ECONNREFUSED")],
        ]);

        redis = await listen(port);
        await recovered();
        expect(log.mock.calls).toEqual([
            ["Cache: Redis"],
            ["Redis: connected again"],
        ]);
    });

    it("answers 503 when Redis is silent", async () => {
        reply = undefined;
        expect((await get()).status).toBe(503);
        reply = "+OK";
        await recovered();
        expect(error.mock.calls).toEqual([
            ["Redis:", expect.stringContaining("Socket timeout")],
        ]);
    });

    it("answers 500 to an error of Redis itself, and logs it", async () => {
        reply = "-WRONGTYPE not a string";
        expect((await get()).status).toBe(500);
        expect(String(error.mock.calls)).toContain("WRONGTYPE");
    });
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
