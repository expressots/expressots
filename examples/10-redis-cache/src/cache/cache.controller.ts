import {
    AppError,
    GET,
    POST,
    StatusCode,
    controller,
    inject,
} from "@expressots/core";
import { CacheProvider } from "../providers/cache.provider";
import {
    CacheParamsSchema,
    SetCacheSchema,
    type CacheParamsDTO,
    type SetCacheDTO,
} from "./cache.dto";

@controller("/cache")
export class CacheController {
    private readonly cache = inject(CacheProvider);

    @GET("/:key", { params: CacheParamsSchema })
    async get({ params: { key } }: { params: CacheParamsDTO }) {
        const value = await this.cache.get(key);
        if (value === null)
            throw new AppError(
                `No cache entry has the key ${key}`,
                StatusCode.NotFound,
            );
        return { key, value, mode: this.cache.mode };
    }

    @POST("/:key", {
        params: CacheParamsSchema,
        body: SetCacheSchema,
        status: StatusCode.Created,
    })
    async set({
        params: { key },
        body: { value, ttlSeconds },
    }: {
        params: CacheParamsDTO;
        body: SetCacheDTO;
    }) {
        await this.cache.set(key, value, ttlSeconds);
        return { key, stored: true, mode: this.cache.mode, ttlSeconds };
    }
}
