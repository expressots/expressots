// Runs from an isolated consumer directory, outside the workspace.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const driver = process.argv[2];
if (driver === "memory")
  assert.throws(() => require.resolve("ioredis"), { code: "MODULE_NOT_FOUND" });

for (const load of [require, (id) => import(id)]) {
  const { createApp, createModule } = await load("@expressots/core");
  const { createTestApp } = await load("@expressots/core/testing");
  const { CACHE_OPTIONS, CacheProvider } = await load("@expressots/cache");

  function start(options) {
    const module = createModule([
      CacheProvider,
      { provide: CACHE_OPTIONS, useValue: options },
    ]);
    return createTestApp(createApp([module]));
  }

  const test = await start({
    driver,
    url: process.env.CACHE_TEST_REDIS_URL,
    namespace: randomUUID(),
  });
  const cache = test.app.get(CacheProvider);
  try {
    assert.equal(cache.mode, driver);
    assert.equal(await cache.ping(), true);
    await cache.set("key", false, 10000);
    assert.equal(await cache.get("key"), false);
    assert.equal(await cache.del("key"), true);
  } finally {
    await test.cleanup();
  }
  assert.equal(await cache.ping(), false);
  if (driver === "memory") {
    await assert.rejects(start({ driver: "redis" }), {
      code: "EXP4003",
      message: /ioredis/,
    });
  }
  console.log(driver, load === require ? "CommonJS" : "ESM", "passed");
}
