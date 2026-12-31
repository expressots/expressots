# @expressots/cache

An application-scoped cache for ExpressoTS 5. Keep entries in a bounded in-memory
map, or share them across processes with Redis. Both drivers use the same async
methods and measure lifetimes in milliseconds.

## Try the local package

This package is pending release. From the repository root, build it and run
[Example 10](../../examples/10-redis-cache/).

```sh
pnpm install
pnpm --filter "@expressots/cache..." build
cd examples/10-redis-cache
npm install
npm run dev
```

For another v5 application, run `npm pack` in the built package directory
(`packages/cache`) and install the resulting tarball in the application.
The application supplies `@expressots/core@^5.0.0`. Only Redis users need
`npm install ioredis@^6.2.0`.

## Register the cache

Bind `CACHE_OPTIONS` once, even if the options are just `{}`. Controllers and
services in this application share one `CacheProvider`.

```ts
import { createModule, inject, provideSingleton } from "@expressots/core";
import {
  CACHE_OPTIONS,
  CacheProvider,
  type CacheOptions,
} from "@expressots/cache";

const options: CacheOptions = {
  driver: "memory",
  capacity: 500,
  defaultTtl: 60000,
};

@provideSingleton()
class Profiles {
  private readonly cache = inject(CacheProvider);

  async name(id: string, load: () => Promise<string>): Promise<string> {
    const key = `profile:${id}`;
    const cached = await this.cache.get<string>(key);
    if (cached !== undefined) return cached;
    const name = await load();
    await this.cache.set(key, name);
    return name;
  }
}

export const ProfilesModule = createModule([
  CacheProvider,
  { provide: CACHE_OPTIONS, useValue: options },
  Profiles,
]);
```

For environment-driven configuration, replace the options declaration with
the following in an application that uses Zod. The application decides what
an absent URL means. The package never reads environment variables.

```ts
import { defineEnv } from "@expressots/core";
import { z } from "zod";

const env = defineEnv(
  z.object({
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  }),
);

const options: CacheOptions = {
  driver: env.REDIS_URL ? "redis" : "memory",
  url: env.REDIS_URL,
  namespace: "profiles",
  defaultTtl: 60000,
};
```

| Option          | Default                  | Meaning                                                                                          |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| `driver`        | `"memory"`               | Select `"redis"` explicitly to use Redis.                                                        |
| `url`           | `redis://127.0.0.1:6379` | Redis endpoint, with `redis://` or `rediss://`.                                                  |
| `namespace`     | `"default"`              | Nonempty Redis key namespace, up to 1024 UTF-8 bytes.                                            |
| `defaultTtl`    | `0`                      | Lifetime in milliseconds when omitted from `set`. Zero disables expiry.                          |
| `capacity`      | `1000`                   | Maximum number of memory entries.                                                                |
| `timeoutMs`     | `2000`                   | Deadline for Redis startup and for each command, in milliseconds.                                |
| `onRedisStatus` | unset                    | Optional callback receiving `"disconnected"` once per outage and `"reconnected"` after recovery. |

The URL may end with a database number, for example `rediss://cache.example.net:6379/2`.
Use `rediss://` for TLS. Query options and fragments are rejected so that
the URL cannot change command timeouts, offline queuing or key prefixes.
If Redis refuses the selected database, the cache stays unavailable until a
connection selects it successfully.

Status notifications are best effort. Errors from `onRedisStatus` are ignored so
logging failures cannot stop reconnection.

## Read and write

- `await cache.set(key, value, ttl?)` stores a copy of a JSON value. Pass a nonnegative integer lifetime in milliseconds. An explicit zero overrides the default.
- `await cache.get<T>(key)` returns a copy or `undefined` for a miss. Values such as `false`, `0`, `""` and `null` are hits. The type parameter describes what you stored and performs no runtime type check.
- `await cache.has(key)` checks existence without changing memory eviction order.
- `await cache.del(key)` returns whether a live entry was removed.
- `await cache.clear()` clears this memory instance or scans and deletes keys in this Redis namespace. Redis clearing is incremental and does not exclude concurrent writes.
- `cache.mode` identifies the driver. `await cache.ping()` reports whether it is usable.

Use string keys. Include tenant and user identifiers whenever results depend on
them. Redis applications sharing a namespace share its data and the effects of
`clear()`. Memory entries belong to one application and disappear on shutdown.
When full, memory drops expired entries first, then the least recently used one.

## Startup and failures

`serve()` waits for bootstrap before listening. If Redis cannot connect, startup
fails. After a lost connection, commands fail promptly while the client
reconnects. Offline writes are never queued, and the provider never switches
drivers. Shutdown disconnects the client.

Startup throws a `FrameworkError` for invalid options (`EXP4006`) or a failed
connection or missing Redis dependency (`EXP4003`).
Check `CacheError.code` to distinguish an outage (`CACHE_UNAVAILABLE`) from a
rejected command (`CACHE_REDIS`), unsupported or corrupt data (`CACHE_DATA`), and use outside
the provider lifecycle (`CACHE_STATE`). The underlying `cause` may contain
sensitive information. Keep it out of public responses.

## Verification

After building, run `pnpm --filter @expressots/cache test` from the repository
root. Set `CACHE_TEST_REDIS_URL` to a test Redis endpoint to include the Redis
conformance, recovery and corrupt-data tests. Without it, those tests are skipped.

Run `npm run test:install` in `packages/cache` to install the tarball into a
temporary application and check CommonJS and ESM with no Redis dependency.
With `CACHE_TEST_REDIS_URL` set, the script also installs ioredis and tests both
module formats against Redis.
