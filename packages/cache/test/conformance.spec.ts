import { randomUUID } from "node:crypto";
import type { CacheProvider, CacheValue } from "../src/index.js";
import { createCache } from "./helpers.js";

const redisUrl = process.env.CACHE_TEST_REDIS_URL;
const drivers = ["memory", ...(redisUrl ? ["redis"] : [])] as (
  "memory" | "redis"
)[];
if (!redisUrl)
  console.warn(
    "Redis conformance NOT run: set CACHE_TEST_REDIS_URL to require real Redis tests.",
  );

for (const driver of drivers) {
  describe(`${driver} shared conformance`, () => {
    let cache: CacheProvider;
    let other: CacheProvider;
    let clock: jest.SpyInstance | undefined;
    let now: number;
    const namespace = `test:${randomUUID()}:*[?]\\:é`;

    beforeEach(async () => {
      now = Date.now();
      if (driver === "memory")
        clock = jest.spyOn(Date, "now").mockImplementation(() => now);
      const options = { driver, defaultTtl: 500, url: redisUrl };
      cache = createCache({ ...options, namespace });
      other = createCache({ ...options, namespace: namespace + ":other" });
      await cache.bootstrap();
      await other.bootstrap();
    });
    afterEach(async () => {
      try {
        if (await cache.ping()) await cache.clear();
        if (await other.ping()) await other.clear();
      } finally {
        await cache.shutdown();
        await other.shutdown();
        clock?.mockRestore();
      }
    });

    async function expire(key: string): Promise<void> {
      if (driver === "memory") {
        now += 501;
        return;
      }
      // Poll the real server's expiry condition with a deadline, not an arbitrary sleep.
      const deadline = Date.now() + 3000;
      while (await cache.has(key)) {
        if (Date.now() >= deadline)
          throw new Error("Redis entry did not expire before deadline");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    it("misses, overwrites, existence and deletion", async () => {
      expect(await cache.get("missing")).toBeUndefined();
      expect(await cache.has("missing")).toBe(false);
      expect(await cache.del("missing")).toBe(false);
      expect(await cache.set("key", "one")).toBeUndefined();
      expect(await cache.get("key")).toBe("one");
      await cache.set("key", "two");
      expect(await cache.get("key")).toBe("two");
      expect(await cache.has("key")).toBe(true);
      expect(await cache.del("key")).toBe(true);
      expect(await cache.del("key")).toBe(false);
    });

    it.each(
      (
        [
          false,
          0,
          "",
          null,
          { nested: [false, 1, null, "é"] },
          [false, 0, "", null],
        ] as CacheValue[]
      ).map((value) => [value]),
    )("round trips JSON value %p", async (value) => {
      await cache.set("value", value, 0);
      expect(await cache.get("value")).toEqual(value);
      expect(await cache.has("value")).toBe(true);
    });

    it("default TTL, explicit override and non-expiring overwrite", async () => {
      await cache.set("default", 1);
      await cache.set("override", 2, 10000);
      await cache.set("persistent", 3, 0);
      await cache.set("remove-expiry", 4);
      await cache.set("remove-expiry", 5, 0);
      await expire("default");
      expect(await cache.get("default")).toBeUndefined();
      expect(await cache.del("default")).toBe(false);
      expect(await cache.get("override")).toBe(2);
      expect(await cache.get("persistent")).toBe(3);
      expect(await cache.get("remove-expiry")).toBe(5);
    });

    it("overwrite updates expiry", async () => {
      await cache.set("key", 1, 10000);
      await cache.set("key", 2, 500);
      await expire("key");
      expect(await cache.get("key")).toBeUndefined();
    });

    it.each([-1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1, "100", null])(
      "rejects invalid TTL %p without storing",
      async (ttl) => {
        await expect(cache.set("invalid", 1, ttl as number)).rejects.toThrow(
          "TTL",
        );
        expect(await cache.has("invalid")).toBe(false);
      },
    );

    it("isolates namespaces and clears only its namespace, including glob characters", async () => {
      for (let i = 0; i < 250; i++) await cache.set(`key:${i}`, i, 0);
      await other.set("key:0", "other", 0);
      expect(await cache.get("key:0")).toBe(0);
      expect(await other.get("key:0")).toBe("other");
      expect(await cache.clear()).toBeUndefined();
      for (let i = 0; i < 250; i++)
        expect(await cache.has(`key:${i}`)).toBe(false);
      expect(await other.get("key:0")).toBe("other");
    });

    it("copies JSON values and keeps malformed Unicode keys distinct", async () => {
      const original = { values: [1] };
      await cache.set("copy", original, 0);
      original.values.push(2);
      const first = await cache.get<typeof original>("copy");
      first!.values.push(3);
      expect(await cache.get("copy")).toEqual({ values: [1] });
      await cache.set("\ud800", "surrogate", 0);
      await cache.set("�", "replacement", 0);
      expect(await cache.get("\ud800")).toBe("surrogate");
    });

    it.each(
      [
        undefined,
        NaN,
        Infinity,
        -0,
        BigInt(1),
        new Date(),
        [undefined],
        { bad: undefined },
        [, 1],
      ].map((value) => [value]),
    )("rejects unsupported value %p", async (value) => {
      await expect(cache.set("bad", value as CacheValue)).rejects.toMatchObject(
        {
          code: "CACHE_DATA",
        },
      );
    });
    it("reports excessive nesting without changing a previous value", async () => {
      let nested: CacheValue = "private";
      for (let i = 0; i < 10000; i++) nested = [nested];
      await cache.set("deep", "previous", 0);
      await expect(cache.set("deep", nested)).rejects.toMatchObject({
        code: "CACHE_DATA",
        cause: undefined,
      });
      expect(await cache.get("deep")).toBe("previous");
    });

    it("rejects arrays with inherited serialization hooks before calling them", async () => {
      const replace = jest.fn(() => "replaced");
      class Values extends Array<number> {
        toJSON() {
          return replace();
        }
      }
      await expect(
        cache.set("array", { nested: new Values(1, 2, 3) }),
      ).rejects.toMatchObject({ code: "CACHE_DATA" });
      expect(replace).not.toHaveBeenCalled();
      expect(await cache.has("array")).toBe(false);
    });

    it("rejects cycles and accessors", async () => {
      const cycle: Record<string, CacheValue> = {};
      cycle.self = cycle;
      await expect(cache.set("bad", cycle)).rejects.toThrow();
      await expect(
        cache.set("bad", {
          get value(): string {
            throw new Error("Getter should not execute");
          },
        }),
      ).rejects.toThrow("accessors");
    });

    it("accepts empty string keys and rejects non-string keys", async () => {
      await cache.set("", false, 0);
      expect(await cache.get("")).toBe(false);
      await expect(cache.set(1 as never, "bad")).rejects.toMatchObject({
        code: "CACHE_DATA",
      });
      expect(await cache.has("1")).toBe(false);
    });

    it("reports connectivity and rejects operations outside lifecycle", async () => {
      const fresh = createCache({ driver, url: redisUrl });
      await expect(fresh.get("key")).rejects.toThrow("not ready");
      expect(await fresh.ping()).toBe(false);
      expect(cache.mode).toBe(driver);
      expect(await cache.ping()).toBe(true);
      await cache.shutdown();
      await cache.shutdown();
      expect(await cache.ping()).toBe(false);
      for (const operation of [
        () => cache.get("x"),
        () => cache.set("x", 1),
        () => cache.del("x"),
        () => cache.has("x"),
        () => cache.clear(),
        () => cache.bootstrap(),
      ]) {
        await expect(operation()).rejects.toMatchObject({
          code: "CACHE_STATE",
        });
      }
    });
  });
}
