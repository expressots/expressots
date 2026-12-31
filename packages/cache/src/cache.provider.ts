import {
  inject,
  provideSingleton,
  token,
  type Bootstrap,
  type Shutdown,
} from "@expressots/core";
import { CacheError, startupError } from "./cache.error.js";
import type { CacheOptions, CacheValue } from "./types.js";
import type { CacheDriver } from "./driver.js";
import { MemoryDriver } from "./memory.driver.js";
import { RedisDriver } from "./redis.driver.js";

export const CACHE_OPTIONS = token<CacheOptions>("CACHE_OPTIONS");

function ttlMilliseconds(ttl: number, option = false): number {
  if (!Number.isSafeInteger(ttl) || ttl < 0) {
    const message =
      "Cache TTL must be a non-negative safe integer in milliseconds";
    throw option
      ? startupError("EXP4006", message)
      : new CacheError("CACHE_DATA", message);
  }
  return ttl;
}

/** Reject values JSON would silently transform or omit. */
function serialize(value: CacheValue): string {
  const ancestors = new Set<object>();
  function validate(item: unknown): void {
    if (item === null || typeof item === "string" || typeof item === "boolean")
      return;
    if (
      typeof item === "number" &&
      Number.isFinite(item) &&
      !Object.is(item, -0)
    )
      return;
    if (typeof item !== "object" || item === null || ancestors.has(item)) {
      throw new CacheError(
        "CACHE_DATA",
        "Cache values must be acyclic JSON data (no undefined, non-finite numbers or negative zero)",
      );
    }
    const array = Array.isArray(item);
    if (array && Object.getPrototypeOf(item) !== Array.prototype)
      throw new CacheError(
        "CACHE_DATA",
        "Cache arrays must be plain JSON arrays",
      );
    if (
      !array &&
      Object.getPrototypeOf(item) !== Object.prototype &&
      Object.getPrototypeOf(item) !== null
    ) {
      throw new CacheError(
        "CACHE_DATA",
        "Cache objects must be plain JSON objects",
      );
    }
    ancestors.add(item);
    const keys = Reflect.ownKeys(item).filter(
      (key) => !(array && key === "length"),
    );
    if (array && keys.length !== item.length)
      throw new CacheError(
        "CACHE_DATA",
        "Cache arrays must be dense without extra properties",
      );
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!descriptor)
        throw new CacheError(
          "CACHE_DATA",
          "Cache values must have stable own properties",
        );
      if (
        typeof key !== "string" ||
        !descriptor.enumerable ||
        !("value" in descriptor) ||
        (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length))
      ) {
        throw new CacheError(
          "CACHE_DATA",
          "Cache values cannot contain symbols, accessors or hidden properties",
        );
      }
      validate(descriptor.value);
    }
    ancestors.delete(item);
  }
  validate(value);
  return JSON.stringify(value);
}

type ResolvedOptions = Required<Omit<CacheOptions, "onRedisStatus">> &
  Pick<CacheOptions, "onRedisStatus">;

function resolveOptions(options: CacheOptions): ResolvedOptions {
  if (!options || typeof options !== "object" || Array.isArray(options))
    throw startupError("EXP4006", "Cache options must be an object");
  const {
    driver = "memory",
    namespace = "default",
    defaultTtl = 0,
    capacity = 1000,
    timeoutMs = 2000,
    url = "redis://127.0.0.1:6379",
    onRedisStatus,
  } = options;
  if (onRedisStatus !== undefined && typeof onRedisStatus !== "function")
    throw startupError("EXP4006", "onRedisStatus must be a function");
  if (driver !== "memory" && driver !== "redis")
    throw startupError("EXP4006", "Cache driver must be memory or redis");
  if (
    typeof namespace !== "string" ||
    namespace.length === 0 ||
    new TextEncoder().encode(namespace).byteLength > 1024 ||
    /[\ud800-\udfff]/u.test(namespace)
  ) {
    throw startupError(
      "EXP4006",
      "Cache namespace must be a non-empty valid Unicode string of at most 1024 UTF-8 bytes",
    );
  }
  ttlMilliseconds(defaultTtl, true);
  if (!Number.isSafeInteger(capacity) || capacity <= 0)
    throw startupError(
      "EXP4006",
      "Cache capacity must be a positive safe integer",
    );
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 2147483647
  )
    throw startupError(
      "EXP4006",
      "Redis timeout must be a positive integer of at most 2147483647 milliseconds",
    );
  const parsed = typeof url === "string" && URL.canParse(url) && new URL(url);
  if (
    !parsed ||
    !parsed.hostname ||
    !["redis:", "rediss:"].includes(parsed.protocol)
  ) {
    throw startupError(
      "EXP4006",
      "Redis URL must use redis:// or rediss:// with a host",
    );
  }
  // ioredis gives URL options precedence over the timeout, queue and key settings.
  if (
    parsed.search ||
    parsed.hash ||
    !/^\/?\d*$/.test(parsed.pathname) ||
    !Number.isSafeInteger(Number(parsed.pathname.slice(1)))
  ) {
    throw startupError(
      "EXP4006",
      "Redis URL accepts only an optional numeric database after the host",
    );
  }
  // The client detects TLS with a case-sensitive check for "rediss://".
  return {
    driver,
    namespace,
    defaultTtl,
    capacity,
    url: parsed.href,
    timeoutMs,
    onRedisStatus,
  };
}

@provideSingleton()
export class CacheProvider implements Bootstrap, Shutdown {
  private readonly options = inject(CACHE_OPTIONS);
  private config?: ResolvedOptions;
  private driver?: CacheDriver;
  private state: "new" | "starting" | "ready" | "stopped" = "new";
  private initialization?: Promise<void>;

  get mode(): "memory" | "redis" {
    return this.config?.driver ?? this.options?.driver ?? "memory";
  }

  async bootstrap(): Promise<void> {
    if (this.state === "ready") return;
    if (this.state === "starting") return this.initialization;
    if (this.state === "stopped")
      throw new CacheError("CACHE_STATE", "Cache provider has been shut down");
    this.config = resolveOptions(this.options);
    this.state = "starting";
    this.initialization = this.initialize(this.config);
    return this.initialization;
  }

  private async initialize(config: ResolvedOptions): Promise<void> {
    try {
      this.driver =
        config.driver === "memory"
          ? new MemoryDriver(config.capacity)
          : await RedisDriver.connect(
              config.url,
              config.timeoutMs,
              config.namespace,
              config.onRedisStatus,
            );
      if (this.state !== "stopped") this.state = "ready";
    } catch (error) {
      if (this.state !== "stopped") this.state = "new";
      throw error;
    }
  }

  private storage(): CacheDriver {
    if (this.state !== "ready" || !this.driver)
      throw new CacheError(
        "CACHE_STATE",
        "Cache provider is not ready. Call bootstrap() before use",
      );
    return this.driver;
  }
  private key(key: string): string {
    if (typeof key !== "string")
      throw new CacheError("CACHE_DATA", "Cache keys must be strings");
    // Encode keys too: Redis UTF-8 replacement must not merge malformed strings.
    return JSON.stringify(key);
  }

  async get<T extends CacheValue = CacheValue>(
    key: string,
  ): Promise<T | undefined> {
    const value = await this.storage().get(this.key(key));
    if (value === undefined) return undefined;
    try {
      const result = JSON.parse(value) as T;
      // Validate external Redis writes too. Corrupt data must never become a miss.
      serialize(result);
      return result;
    } catch {
      // JSON parser errors can expose cached values in their messages and stacks.
      throw new CacheError(
        "CACHE_DATA",
        "Cache contains invalid serialized JSON data",
      );
    }
  }
  async set(key: string, value: CacheValue, ttl?: number): Promise<void> {
    const driver = this.storage();
    const encodedKey = this.key(key);
    let serialized: string;
    try {
      serialized = serialize(value);
    } catch (error) {
      if (error instanceof CacheError) throw error;
      throw new CacheError("CACHE_DATA", "Cache value could not be serialized");
    }
    await driver.set(
      encodedKey,
      serialized,
      ttlMilliseconds(ttl === undefined ? (this.config?.defaultTtl ?? 0) : ttl),
    );
  }
  async del(key: string): Promise<boolean> {
    return this.storage().del(this.key(key));
  }
  async has(key: string): Promise<boolean> {
    return this.storage().has(this.key(key));
  }
  async clear(): Promise<void> {
    await this.storage().clear();
  }

  async ping(): Promise<boolean> {
    return this.state === "ready" && !!this.driver && this.driver.connected();
  }

  async shutdown(): Promise<void> {
    const initialization =
      this.state === "starting" ? this.initialization : undefined;
    this.state = "stopped";
    if (initialization) {
      try {
        await initialization;
      } catch {
        /* Failed initialization already disconnected. */
      }
    }
    const driver = this.driver;
    this.driver = undefined;
    await driver?.shutdown();
  }
}
