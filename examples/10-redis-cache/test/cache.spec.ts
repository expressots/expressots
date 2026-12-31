import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { CACHE_OPTIONS, CacheProvider } from "@expressots/cache";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { cacheOptions } from "../src/app.module";

/** The application with this Redis, or in memory, whatever the shell sets. */
const start = (url?: string): Promise<TestAppResult> =>
    createTestApp(app, {
        mockProviders: [
            { provide: CACHE_OPTIONS, useValue: cacheOptions(url) },
        ],
    });

afterEach(() => jest.restoreAllMocks());

describe("in memory", () => {
    let test: TestAppResult;
    let now: jest.SpyInstance;
    beforeEach(async () => {
        now = jest.spyOn(Date, "now").mockReturnValue(Date.now());
        test = await start();
    });
    afterEach(() => test.cleanup());

    it("reports a healthy memory cache", async () => {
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

    it("keeps an entry for the requested number of seconds", async () => {
        const path = "/api/cache/short";
        const started = Date.now();
        await test.request
            .post(path)
            .send({ value: "hello", ttlSeconds: 60 })
            .expectStatus(201)
            .expectBody({ ttlSeconds: 60 })
            .execute();
        now.mockReturnValue(started + 59_999);
        await test.request.get(path).expectStatus(200).execute();
        now.mockReturnValue(started + 60_000);
        await test.request.get(path).expectStatus(404).execute();
    });

    it("keeps the 1000 most recently used entries", async () => {
        const cache = test.app.get(CacheProvider);
        for (let i = 0; i < 1000; i++)
            await cache.set(`key-${i}`, "value", 60_000);
        await cache.get("key-0");
        await cache.set("new", "value", 60_000);
        expect(await cache.get("key-0")).toBe("value");
        expect(await cache.get("key-1")).toBeUndefined();
        expect(await cache.get("new")).toBe("value");
    });
});

it("does not start when REDIS_URL names a Redis that is not there", async () => {
    await expect(start("redis://127.0.0.1:1")).rejects.toMatchObject({
        code: "EXP4003",
    });
});

describe("when Redis goes away", () => {
    jest.setTimeout(15_000);

    // A small Redis stand-in. GET returns a JSON string and PING returns PONG.
    let reply: string | undefined;
    let rejectSelection: boolean;
    let rejected: number;
    const sockets = new Set<Socket>();
    const listen = (port = 0) =>
        new Promise<ReturnType<typeof createServer>>((resolve) => {
            const server = createServer((socket) => {
                sockets.add(socket.on("error", () => undefined));
                socket.on("data", (data) => {
                    if (!reply) return;
                    const commands = /^\*\d+\r\n\$\d+\r\n(\w+)/gm;
                    for (const [, command] of String(data).matchAll(commands)) {
                        let answer = reply;
                        if (command.toLowerCase() === "ping") answer = "+PONG";
                        if (command.toLowerCase() === "select") {
                            if (rejectSelection) rejected++;
                            answer = rejectSelection
                                ? "-ERR DB index is out of range"
                                : "+OK";
                        }
                        socket.write(`${answer}\r\n`);
                    }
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
    let log: jest.SpyInstance;
    beforeEach(async () => {
        error = jest.spyOn(console, "error").mockImplementation();
        log = jest.spyOn(console, "log").mockImplementation();
        reply = '+"hello"';
        rejectSelection = false;
        rejected = 0;
        redis = await listen();
        ({ port } = redis.address() as AddressInfo);
        test = await start(`redis://127.0.0.1:${port}/1`);
    });
    afterEach(async () => {
        await test?.cleanup();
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
        const deadline = Date.now() + 5000;
        while ((await get()).status !== 200) {
            if (Date.now() > deadline) throw new Error("Redis did not recover");
            await wait(20);
        }
    };

    it("refuses to start on the default database when SELECT fails", async () => {
        rejectSelection = true;
        await expect(
            start(`redis://127.0.0.1:${port}/128`),
        ).rejects.toMatchObject({
            code: "EXP4003",
            cause: expect.objectContaining({
                message: expect.stringContaining("DB index"),
            }),
        });
    });

    it("stays unavailable until a reconnect selects the requested database", async () => {
        rejectSelection = true;
        hangUp();
        const deadline = Date.now() + 5000;
        while (rejected < 2) {
            if (Date.now() > deadline)
                throw new Error("Expected another SELECT attempt");
            await wait(20);
        }
        expect(await test.app.get(CacheProvider).ping()).toBe(false);
        expect((await get()).status).toBe(503);
        expect((await set()).status).toBe(503);
        expect(log).not.toHaveBeenCalled();
        rejectSelection = false;
        await recovered();
        expect(error.mock.calls).toEqual([["Redis: connection lost"]]);
        expect(log.mock.calls).toEqual([["Redis: connected again"]]);
    });

    it("keeps the selected database when a maintenance handoff would fail SELECT", async () => {
        rejectSelection = true;
        const [socket] = sockets;
        socket.write(`>4\r\n+MOVING\r\n:1\r\n:3\r\n+127.0.0.1:${port}\r\n`);
        expect(await test.app.get(CacheProvider).ping()).toBe(true);
        await wait(300);
        expect((await get()).status).toBe(200);
        expect(sockets.size).toBe(1);
        expect(rejected).toBe(0);
    });

    it("reports degraded health, answers 503, and recovers", async () => {
        redis.close();
        hangUp();
        await test.request
            .get("/api/health")
            .expectStatus(200)
            .expectBody({
                status: "degraded",
                cache: { mode: "redis", healthy: false },
            })
            .execute();
        for (let i = 0; i < 10; i++) {
            const { status, body } = i % 2 ? await get() : await set();
            expect([status, body.detail]).toEqual([
                503,
                "The cache is not available",
            ]);
        }
        await wait(300); // More than one reconnect attempt, only one warning.
        expect(error.mock.calls).toEqual([["Redis: connection lost"]]);

        redis = await listen(port);
        await recovered();
        expect(log.mock.calls).toEqual([["Redis: connected again"]]);
        await test.request
            .get("/api/health")
            .expectStatus(200)
            .expectBody({
                status: "ok",
                cache: { mode: "redis", healthy: true },
            })
            .execute();
    });

    it("answers 503 when Redis is silent", async () => {
        reply = undefined;
        expect((await get()).status).toBe(503);
        reply = '+"hello"';
        await recovered();
        expect(error.mock.calls).toEqual([["Redis: connection lost"]]);
        expect(log.mock.calls).toEqual([["Redis: connected again"]]);
    });

    it("answers 500 to an error of Redis itself, and logs it", async () => {
        reply = "-WRONGTYPE not a string";
        expect((await get()).status).toBe(500);
        expect(error).toHaveBeenCalled();
    });
});

// Runs only when you name a Redis for it.
const { TEST_REDIS_URL } = process.env;
(TEST_REDIS_URL ? it : it.skip)("stores in Redis", async () => {
    const test = await start(TEST_REDIS_URL);
    try {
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
