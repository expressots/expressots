import {
    controller,
    Get,
    Post,
    param,
    validatedBody,
} from "@expressots/adapter-express";
import { inject, NotFoundError } from "@expressots/core";
import { z } from "zod";
import { RedisCacheProvider } from "@providers/cache/redis-cache.provider";

// Any other body is answered with 400, before the cache is written.
const SetCacheSchema = z.object({
    value: z.string(),
    ttlSeconds: z.number().int().positive().optional(),
});

type SetCacheDto = z.infer<typeof SetCacheSchema>;

@controller("/cache")
export class CacheController {
    constructor(
        @inject(RedisCacheProvider) private readonly cache: RedisCacheProvider,
    ) {}

    @Get("/:key")
    async get(@param("key") key: string) {
        const value = await this.cache.get(key);
        if (value === null) {
            throw new NotFoundError("Cache entry", key);
        }

        return { key, value, mode: this.cache.mode };
    }

    @Post("/:key")
    async set(
        @param("key") key: string,
        @validatedBody(SetCacheSchema) dto: SetCacheDto,
    ) {
        await this.cache.set(key, dto.value, dto.ttlSeconds);
        return {
            key,
            stored: true,
            mode: this.cache.mode,
            ttlSeconds: dto.ttlSeconds ?? null,
        };
    }
}
