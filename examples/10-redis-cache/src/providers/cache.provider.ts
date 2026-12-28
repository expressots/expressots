import {
    AppError,
    inject,
    provideSingleton,
    StatusCode,
    type Bootstrap,
    type Shutdown,
} from "@expressots/core";
import { Redis } from "ioredis";
import { ENV } from "../env";

/** How many entries the memory holds; the oldest one makes room for the next. */
export const MAX_ENTRIES = 1000;

/** A cache in Redis, or in this process when REDIS_URL is not set. */
@provideSingleton()
export class CacheProvider implements Bootstrap, Shutdown {
    private readonly env = inject(ENV);
    private readonly memory = new Map<
        string,
        { value: string; expiresAt: number }
    >();
    private redis?: Redis;
    private lost = false;

    get mode(): "redis" | "memory" {
        return this.env.REDIS_URL ? "redis" : "memory";
    }

    async bootstrap(): Promise<void> {
        if (!this.env.REDIS_URL) {
            console.log("Cache: in memory, REDIS_URL is not set");
            return;
        }
        const redis = new Redis(this.env.REDIS_URL, {
            lazyConnect: true,
            // Callers choose the key: they reach no other key of this Redis.
            keyPrefix: "cache:",
            // While Redis is gone a command fails at once, and is not queued.
            enableOfflineQueue: false,
            commandTimeout: 2000,
            // A Redis that is silent for so long is gone too: connect again.
            socketTimeout: 2000,
            // How long a lost connection may hold the process at the stop.
            disconnectTimeout: 500,
        });
        // One line when Redis is lost and one when it is back, not one for
        // each attempt to connect.
        redis.on("error", ({ message }) => {
            if (!this.lost) console.error("Redis:", message);
            this.lost = true;
        });
        redis.on("ready", () => {
            if (this.lost) console.log("Redis: connected again");
            this.lost = false;
        });
        try {
            await redis.connect();
        } catch (error) {
            redis.disconnect(); // or it goes on trying
            throw error;
        }
        this.redis = redis;
        console.log("Cache: Redis");
    }

    shutdown(): void {
        this.redis?.disconnect();
    }

    async get(key: string): Promise<string | null> {
        if (this.redis) return this.answer(this.redis.get(key));
        const entry = this.memory.get(key);
        return entry && entry.expiresAt > Date.now() ? entry.value : null;
    }

    async set(key: string, value: string, ttlSeconds: number): Promise<void> {
        if (this.redis) {
            await this.answer(this.redis.set(key, value, "EX", ttlSeconds));
            return;
        }
        // Deleted first, so that the entry becomes the newest of the Map.
        this.memory.delete(key);
        const [oldest] = this.memory.keys();
        if (oldest !== undefined && this.memory.size >= MAX_ENTRIES)
            this.memory.delete(oldest);
        const expiresAt = Date.now() + ttlSeconds * 1000;
        this.memory.set(key, { value, expiresAt });
    }

    async ping(): Promise<boolean> {
        if (!this.redis) return true;
        return this.redis.ping().then(
            () => true,
            () => false,
        );
    }

    /** Without Redis a caller gets 503. Any other error is a mistake: 500, and logged. */
    private async answer<T>(command: Promise<T>): Promise<T> {
        try {
            return await command;
        } catch (error) {
            const { message } = error as Error;
            if (
                this.redis?.status === "ready" &&
                message !== "Command timed out"
            )
                throw error;
            throw new AppError(
                "The cache is not available",
                StatusCode.ServiceUnavailable,
            );
        }
    }
}
