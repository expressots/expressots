import { createServer, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { namespacePrefix, type RedisDriver } from "../src/redis.driver.js";
import { createCache } from "./helpers.js";

beforeAll(async () => {
  await import("ioredis");
}, 60000);

it("bounds initialization against a TCP server that never responds", async () => {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No test server port");
  const cache = createCache({
    driver: "redis",
    url: `redis://127.0.0.1:${address.port}`,
    timeoutMs: 100,
  });
  try {
    const initialization = cache.bootstrap();
    const shutdown = cache.shutdown();
    await expect(cache.bootstrap()).rejects.toThrow("shut down");
    await expect(initialization).rejects.toMatchObject({
      code: "EXP4003",
      cause: expect.any(Error),
    });
    await shutdown;
    expect(await cache.ping()).toBe(false);
    await expect(cache.set("after-shutdown", 1)).rejects.toThrow("not ready");
  } finally {
    await cache.shutdown();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("begins a mixed-case rediss connection with a TLS handshake", async () => {
  let firstByte: number | undefined;
  const server = createServer((socket) => {
    socket.once("data", (data) => {
      firstByte = data[0];
      socket.destroy();
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  const cache = createCache({
    driver: "redis",
    url: `ReDiSs://127.0.0.1:${address.port}`,
  });
  try {
    await expect(cache.bootstrap()).rejects.toMatchObject({ code: "EXP4003" });
    expect(firstByte).toBe(0x16); // TLS handshake record, before any RESP data.
  } finally {
    await cache.shutdown();
    server.close();
  }
});

it("reports an outage between the socket's end and close events", async () => {
  let peer!: Socket;
  const server = createServer((socket) => {
    peer = socket;
    socket.on("data", (data) => {
      for (const [, name] of String(data).matchAll(
        /^\*\d+\r\n\$\d+\r\n(\w+)/gm,
      )) {
        socket.write(name.toLowerCase() === "ping" ? "+PONG\r\n" : "+OK\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  const cache = createCache({
    driver: "redis",
    url: `redis://127.0.0.1:${address.port}`,
  });
  try {
    await cache.bootstrap();
    const client = (cache["driver"] as RedisDriver)["client"];
    const ended = once(client.stream, "end", {
      signal: AbortSignal.timeout(3000),
    });
    peer.end();
    await ended;
    await expect(cache.get("key")).rejects.toMatchObject({
      code: "CACHE_UNAVAILABLE",
      cause: expect.anything(),
    });
  } finally {
    await cache.shutdown();
    peer?.destroy();
    server.close();
  }
});

const url = process.env.CACHE_TEST_REDIS_URL;
(url ? describe : describe.skip)("real Redis failure behavior", () => {
  it("recovers even when status notifications throw or reject", async () => {
    const events: string[] = [];
    const cache = createCache({
      driver: "redis",
      url,
      onRedisStatus(status) {
        events.push(status);
        if (status === "disconnected") throw new Error("logger threw");
        return Promise.reject(new Error("logger rejected"));
      },
    });
    await cache.bootstrap();
    try {
      const client = (cache["driver"] as RedisDriver)["client"];
      const ready = once(client, "ready", {
        signal: AbortSignal.timeout(3000),
      });
      client.disconnect(true);
      await ready;
      expect(await cache.ping()).toBe(true);
      expect(events).toEqual(["disconnected", "reconnected"]);
    } finally {
      await cache.shutdown();
    }
  });

  it("fails while disconnected and recovers without replaying a write", async () => {
    const cache = createCache({
      driver: "redis",
      namespace: randomUUID(),
      url,
      timeoutMs: 500,
    });
    await cache.bootstrap();
    try {
      // Drop only this provider's socket, leaving the real Redis server alone.
      const client = (cache["driver"] as RedisDriver)["client"];
      const signal = AbortSignal.timeout(3000);
      const closed = once(client, "close", { signal });
      client.disconnect(true);
      await closed;
      expect(await cache.ping()).toBe(false);
      await expect(cache.get("key")).rejects.toMatchObject({
        code: "CACHE_UNAVAILABLE",
        cause: expect.any(Error),
      });
      await expect(cache.set("key", "offline", 10000)).rejects.toMatchObject({
        code: "CACHE_UNAVAILABLE",
      });
      await once(client, "ready", { signal });
      expect(await cache.ping()).toBe(true);
      expect(await cache.get("key")).toBeUndefined();
    } finally {
      await cache.shutdown();
    }
  });
  it("rejects corrupted backend data and shares data only for exactly equal namespaces", async () => {
    const { Redis } = await import("ioredis");
    const client = new Redis(url!);
    const namespace = `test:${randomUUID()}`;
    const cache = createCache({ driver: "redis", namespace, url });
    const second = createCache({ driver: "redis", namespace, url });
    try {
      await cache.bootstrap();
      await second.bootstrap();
      await cache.set("shared", false, 0);
      expect(await second.get("shared")).toBe(false);
      await client.set(
        namespacePrefix(namespace) + JSON.stringify("corrupt"),
        "not-json",
      );
      const corrupt = cache.get("corrupt");
      await expect(corrupt).rejects.toMatchObject({
        code: "CACHE_DATA",
        cause: undefined,
      });
      await expect(corrupt).rejects.not.toThrow("not-json");
      // Invalid bytes between quotes must not turn into a valid JSON string.
      await client.set(
        namespacePrefix(namespace) + JSON.stringify("bytes"),
        Buffer.from([0x22, 0xff, 0x22]),
      );
      await expect(cache.get("bytes")).rejects.toMatchObject({
        code: "CACHE_DATA",
        cause: undefined,
      });
      await cache.set("bytes", "�");
      expect(await cache.get("bytes")).toBe("�");
      await client.rpush(
        namespacePrefix(namespace) + JSON.stringify("list"),
        "item",
      );
      await expect(cache.get("list")).rejects.toMatchObject({
        code: "CACHE_REDIS",
        cause: expect.objectContaining({
          message: expect.stringContaining("WRONGTYPE"),
        }),
      });
    } finally {
      try {
        if (await cache.ping()) await cache.clear();
      } finally {
        await cache.shutdown();
        await second.shutdown();
        client.disconnect();
      }
    }
  });
});
