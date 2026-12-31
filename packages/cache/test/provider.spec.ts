import { createApp, createModule, FrameworkError } from "@expressots/core";
import { CacheProvider, type CacheOptions } from "../src/index.js";
import { createCache, createCacheApp } from "./helpers.js";

describe("cache options and application lifecycle", () => {
  it("requires a CACHE_OPTIONS binding", () => {
    expect(() => createApp([createModule([CacheProvider])])).toThrow(
      "CACHE_OPTIONS",
    );
  });

  it("uses only injected options, defaulting to memory", async () => {
    const env = jest.replaceProperty(process, "env", {
      ...process.env,
      CACHE_DRIVER: "redis",
      CACHE_CAPACITY: "1",
      CACHE_DEFAULT_TTL_MS: "-1",
      REDIS_URL: "invalid",
    });
    try {
      const { app, cache } = createCacheApp();
      expect(await cache.ping()).toBe(false);
      expect(cache.mode).toBe("memory");
      expect(app.describe().providers).toContainEqual(
        expect.objectContaining({
          token: "CacheProvider",
          scope: "application",
        }),
      );
      await app.start();
      try {
        expect(await cache.ping()).toBe(true);
        await cache.set("a", false);
        await cache.set("b", 2);
        expect(await cache.get("a")).toBe(false);
      } finally {
        await app.stop();
      }
      expect(await cache.ping()).toBe(false);
    } finally {
      env.restore();
    }
  });

  it("keeps settings and entries local to each application", async () => {
    const options: CacheOptions = { capacity: 1 };
    const first = createCacheApp(options);
    const second = createCacheApp({ capacity: 2 });
    await first.app.start();
    await second.app.start();
    try {
      options.capacity = 3;
      options.driver = "redis";
      expect(first.cache.mode).toBe("memory");
      await first.cache.set("a", 1);
      expect(await second.cache.get("a")).toBeUndefined();
      await second.cache.set("a", 2);
      await first.cache.set("b", 3);
      await second.cache.set("b", 4);
      expect(await first.cache.get("a")).toBeUndefined();
      expect(await second.cache.get("a")).toBe(2);
    } finally {
      await first.app.stop();
      await second.app.stop();
    }
  });

  it.each([
    { capacity: 0 },
    { defaultTtl: null },
    { capacity: 1.5 },
    { namespace: "" },
    { namespace: "\ud800" },
    { namespace: "é".repeat(513) },
    { defaultTtl: -1 },
    { driver: "bad" },
    { url: "invalid password" },
    { url: "https://user:password@example.org" },
    { url: "redis://" },
    { url: "redis://localhost/oops" },
    { url: "redis://localhost/1extra" },
    { url: "redis://localhost/1/2" },
    { url: "redis://localhost/-1" },
    { url: "redis://localhost/9007199254740992" },
    { url: "redis://localhost?enableOfflineQueue=false" },
    { url: "redis://localhost?commandTimeout=90000" },
    { url: "redis://localhost?keyPrefix=foo:" },
    { onRedisStatus: "invalid" },
    { timeoutMs: 0 },
    { timeoutMs: 2147483648 },
  ])("rejects invalid options %p at startup", async (options) => {
    const { app, cache } = createCacheApp(options as CacheOptions);
    const start = app.start();
    await expect(start).rejects.toBeInstanceOf(FrameworkError);
    await expect(start).rejects.toMatchObject({ code: "EXP4006" });
    await expect(start).rejects.not.toThrow("password");
    expect(await cache.ping()).toBe(false);
    await app.stop();
  });

  it("shares concurrent initialization and permits retry after failure", async () => {
    const cache = createCache({
      driver: "redis",
      url: "redis://user:secret@127.0.0.1:1",
      timeoutMs: 100,
    });
    const [first, second] = await Promise.allSettled([
      cache.bootstrap(),
      cache.bootstrap(),
    ]);
    if (first.status !== "rejected" || second.status !== "rejected")
      throw new Error("Expected both Redis connection attempts to fail");
    expect(first.reason).toBe(second.reason);
    expect(first.reason).toBeInstanceOf(FrameworkError);
    expect(first.reason).toMatchObject({
      code: "EXP4003",
      cause: expect.anything(),
    });
    expect(first.reason.message).not.toContain("secret");
    expect(await cache.ping()).toBe(false);
    const retry = cache.bootstrap();
    await expect(retry).rejects.toMatchObject({ code: "EXP4003" });
    await expect(retry).rejects.not.toBe(first.reason);
    await cache.shutdown();
  });
});
