import type { Redis } from "ioredis";
import { CacheError, startupError } from "./cache.error.js";
import type { CacheDriver } from "./driver.js";
import type { CacheOptions } from "./types.js";

/** Prefix is length-framed, so overlapping namespaces remain independent. */
export function namespacePrefix(namespace: string): string {
  const length = new TextEncoder().encode(namespace).byteLength;
  return `expressots-cache:${length}:${namespace}:`;
}

export class RedisDriver implements CacheDriver {
  private connectionError?: Error;

  private constructor(
    private readonly client: Redis,
    private readonly prefix: string,
  ) {}

  static async connect(
    url: string,
    timeoutMs: number,
    namespace: string,
    onStatus?: CacheOptions["onRedisStatus"],
  ): Promise<RedisDriver> {
    let RedisConstructor: typeof Redis;
    try {
      // Kept inside connect; importing the package or selecting memory never loads ioredis.
      const module = await import("ioredis");
      RedisConstructor = module.Redis;
    } catch (cause) {
      throw startupError(
        "EXP4003",
        "Redis cache requires optional peer ioredis. Install it with npm install ioredis@^6.2.0",
        cause,
      );
    }
    let client: Redis;
    try {
      client = new RedisConstructor(url, {
        lazyConnect: true,
        // Maintenance handoffs bypass our SELECT protection.
        maintNotifications: "disabled",
        connectTimeout: timeoutMs,
        commandTimeout: timeoutMs,
        // A silent socket must also be replaced after a command times out.
        socketTimeout: timeoutMs,
        disconnectTimeout: 500,
        // Reconnect in the background, but never queue or replay commands.
        enableOfflineQueue: false,
        autoResendUnfulfilledCommands: false,
        maxRetriesPerRequest: 0,
      });
    } catch (cause) {
      throw startupError(
        "EXP4006",
        "Redis cache initialization failed. Check connectivity and Redis configuration.",
        cause,
      );
    }
    const driver = new RedisDriver(client, namespacePrefix(namespace));
    // A rejected SELECT emits an error but ioredis still reports "ready" on
    // database zero. Keep that connection unusable until a fresh handshake.
    client.on("connect", () => {
      driver.connectionError = undefined;
    });
    client.on("error", (error) => {
      if (client.status !== "ready") driver.connectionError = error;
    });
    client.on("ready", () => {
      if (driver.connectionError) client.disconnect(true);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = await Promise.race([
        client.connect().then(() => {
          if (driver.connectionError) throw driver.connectionError;
          return client.ping();
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Connection timed out")),
            timeoutMs,
          );
        }),
      ]);
      if (reply !== "PONG") throw new Error("Unexpected PING reply");
      if (onStatus) {
        let lost = false;
        // A logger can throw or return a rejected promise. Neither should
        // interrupt the Redis event handler or the application's recovery.
        const notify = (status: "disconnected" | "reconnected"): void => {
          void Promise.resolve()
            .then(() => onStatus(status))
            .catch(() => undefined);
        };
        client.on("reconnecting", () => {
          if (lost) return;
          lost = true;
          notify("disconnected");
        });
        client.on("ready", () => {
          if (!lost || driver.connectionError) return;
          lost = false;
          notify("reconnected");
        });
      }
      return driver;
    } catch (cause) {
      client.disconnect();
      throw startupError(
        "EXP4003",
        "Redis cache initialization failed. Check connectivity and Redis configuration.",
        driver.connectionError ?? cause,
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async command<T>(operation: () => Promise<T>): Promise<T> {
    if (this.connectionError)
      throw new CacheError(
        "CACHE_UNAVAILABLE",
        "Redis cache unavailable",
        this.connectionError,
      );
    try {
      return await operation();
    } catch (cause) {
      const replyError = cause instanceof Error && cause.name === "ReplyError";
      // The stream can stop accepting writes before the ready status changes.
      if (
        !replyError &&
        (this.client.status !== "ready" ||
          (cause instanceof Error &&
            (cause.message === "Command timed out" ||
              cause.message ===
                "Stream isn't writeable and enableOfflineQueue options is false")))
      ) {
        throw new CacheError(
          "CACHE_UNAVAILABLE",
          "Redis cache unavailable",
          cause,
        );
      }
      throw new CacheError(
        "CACHE_REDIS",
        "Redis cache operation failed",
        cause,
      );
    }
  }

  async get(key: string): Promise<string | undefined> {
    const bytes = await this.command(() =>
      this.client.getBuffer(this.prefix + key),
    );
    if (bytes === null) return undefined;
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      throw new CacheError("CACHE_DATA", "Cache contains invalid UTF-8 data");
    }
  }
  async set(key: string, value: string, ttl: number): Promise<void> {
    await this.command(async () => {
      if (ttl > 0) await this.client.set(this.prefix + key, value, "PX", ttl);
      else await this.client.set(this.prefix + key, value);
    });
  }
  async del(key: string): Promise<boolean> {
    return this.command(
      async () => (await this.client.del(this.prefix + key)) > 0,
    );
  }
  async has(key: string): Promise<boolean> {
    return this.command(
      async () => (await this.client.exists(this.prefix + key)) > 0,
    );
  }
  async clear(): Promise<void> {
    const pattern = this.prefix.replace(/[\\*?[\]]/g, "\\$&") + "*";
    // Check the connection again before each command, including after a reconnect.
    let cursor = "0";
    do {
      const page = await this.command(() =>
        this.client.scan(cursor, "MATCH", pattern, "COUNT", 100),
      );
      cursor = page[0];
      // COUNT is a hint; independently bound each deletion command.
      const keys = page[1].filter((key) => key.startsWith(this.prefix));
      for (let offset = 0; offset < keys.length; offset += 100) {
        await this.command(() =>
          this.client.del(...keys.slice(offset, offset + 100)),
        );
      }
    } while (cursor !== "0");
  }
  async connected(): Promise<boolean> {
    if (this.client.status !== "ready" || this.connectionError) return false;
    try {
      return (await this.client.ping()) === "PONG";
    } catch {
      return false;
    }
  }
  async shutdown(): Promise<void> {
    // disconnect is immediate and cannot hang on a stalled QUIT response.
    this.client.disconnect();
  }
}
