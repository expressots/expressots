import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { AddressInfo, createServer, Socket } from "node:net";
import { App } from "../src/app";
import { RedisCacheProvider } from "../src/providers/cache/redis-cache.provider";

setupExpressoTSMatchers();

describe("Redis cache", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            // Empty: in memory, also when the shell sets REDIS_URL.
            env: { NODE_ENV: "test", REDIS_URL: "" },
            autoCleanup: false,
            shutdown: true,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("GET /api/health reports cache health", async () => {
        const response = await testApp.request
            .get("/api/health")
            .expectStatus(200)
            .execute();

        expect(response.body).toMatchObject({
            status: "ok",
            cache: {
                mode: "memory",
                healthy: true,
            },
        });
    });

    it("POST then GET /api/cache/:key stores and retrieves values", async () => {
        await testApp.request
            .post("/api/cache/greeting")
            .send({ value: "hello" })
            .expectStatus(201)
            .execute();

        const response = await testApp.request
            .get("/api/cache/greeting")
            .expectStatus(200)
            .execute();

        expect(response.body).toMatchObject({
            key: "greeting",
            value: "hello",
            mode: "memory",
        });
    });

    it.each([
        ["no body", undefined],
        ["a value that is not a string", { value: { a: 1 } }],
        ["a lifetime that is not a number", { value: "a", ttlSeconds: "5" }],
        ["a lifetime of 0", { value: "a", ttlSeconds: 0 }],
    ])("answers 400 to %s, and stores nothing", async (_case, body) => {
        await testApp.request
            .post("/api/cache/rejected")
            .send(body)
            .expectStatus(400)
            .execute();

        await testApp.request
            .get("/api/cache/rejected")
            .expectStatus(404)
            .execute();
    });

    it("GET /api/cache/:key returns 404 on cache miss", async () => {
        await testApp.request
            .get("/api/cache/missing-key")
            .expectStatus(404)
            .execute();
    });
});

describe("RedisCacheProvider", () => {
    const { REDIS_URL, TEST_REDIS_URL } = process.env;

    // Accepts connections, and answers only while `answers` is true.
    let answers = false;
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
        sockets.push(socket);
        socket.on("error", () => undefined);
        socket.on("data", (data) => {
            const commands = String(data).match(/^\*\d+/gm) ?? [];
            if (answers) socket.write("+PONG\r\n".repeat(commands.length));
        });
    });

    function stopServer(): void {
        server.close();
        sockets.splice(0).forEach((socket) => socket.destroy());
    }

    async function startWithServer(): Promise<RedisCacheProvider> {
        await once(server.listen(0, "127.0.0.1"), "listening");
        const { port } = server.address() as AddressInfo;
        process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
        const cache = new RedisCacheProvider();
        await cache.bootstrap();
        return cache;
    }

    afterEach(() => {
        stopServer();
        if (REDIS_URL === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = REDIS_URL;
    });

    it("caches in memory when Redis does not answer", async () => {
        process.env.REDIS_URL = "redis://127.0.0.1:1";
        const cache = new RedisCacheProvider();

        await cache.bootstrap();

        expect(cache.mode).toBe("memory");
        await cache.shutdown();
    });

    it.each([
        ["freezes", () => void (answers = false)],
        ["is gone", stopServer],
    ])("shuts down at once when Redis %s", async (_case, loseRedis) => {
        answers = true;
        const cache = await startWithServer();
        expect(cache.mode).toBe("redis");

        loseRedis();
        const pending = expect(cache.get("key")).rejects.toThrow("closed");
        await cache.shutdown();
        await pending;
    });

    it("caches in memory when Redis accepts and never answers", async () => {
        answers = false;
        const cache = await startWithServer();

        expect(cache.mode).toBe("memory");
        await cache.shutdown();
    }, 10_000);

    (TEST_REDIS_URL ? it : it.skip)("caches in Redis", async () => {
        process.env.REDIS_URL = TEST_REDIS_URL;
        const cache = new RedisCacheProvider();
        await cache.bootstrap();
        const { mode } = cache;

        const key = `test:${randomUUID()}`;
        await cache.set(key, "hello", 60);
        const stored = await cache.get(key);
        await cache.del(key);
        const deleted = await cache.get(key);
        await cache.shutdown();

        expect({ mode, stored, deleted }).toEqual({
            mode: "redis",
            stored: "hello",
            deleted: null,
        });
    });
});
