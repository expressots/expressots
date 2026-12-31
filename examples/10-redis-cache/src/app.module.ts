import {
    CACHE_OPTIONS,
    CacheProvider,
    type CacheOptions,
} from "@expressots/cache";
import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { CacheController } from "./cache/cache.controller";
import { env } from "./env";

export function cacheOptions(url?: string): CacheOptions {
    return {
        driver: url ? "redis" : "memory",
        url,
        namespace: "10-redis-cache",
        capacity: 1000,
        timeoutMs: 2000,
        onRedisStatus(status) {
            if (status === "disconnected")
                console.error("Redis: connection lost");
            else console.log("Redis: connected again");
        },
    };
}

export const AppModule = createModule([
    AppController,
    CacheController,
    CacheProvider,
    { provide: CACHE_OPTIONS, useValue: cacheOptions(env.REDIS_URL) },
]);
