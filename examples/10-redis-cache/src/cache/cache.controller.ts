import { CacheError, CacheProvider } from "@expressots/cache";
import {
    AppError,
    GET,
    POST,
    StatusCode,
    controller,
    inject,
} from "@expressots/core";
import {
    CacheParamsSchema,
    SetCacheSchema,
    type CacheParamsDTO,
    type SetCacheDTO,
} from "./cache.dto";

// Return a problem response for an outage. Other errors go to the 500 handler.
function unavailable(error: unknown): Response {
    if (error instanceof CacheError && error.code === "CACHE_UNAVAILABLE")
        return Response.json(
            {
                title: "Service Unavailable",
                status: StatusCode.ServiceUnavailable,
                detail: "The cache is not available",
            },
            {
                status: StatusCode.ServiceUnavailable,
                headers: { "content-type": "application/problem+json" },
            },
        );
    throw error;
}

@controller("/cache")
export class CacheController {
    private readonly cache = inject(CacheProvider);

    @GET("/:key", { params: CacheParamsSchema })
    async get({ params: { key } }: { params: CacheParamsDTO }) {
        const value = await this.cache.get<string>(key).catch(unavailable);
        if (value instanceof Response) return value;
        if (value === undefined)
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
        const failed = await this.cache
            .set(key, value, ttlSeconds * 1000)
            .catch(unavailable);
        if (failed) return failed;
        return { key, stored: true, mode: this.cache.mode, ttlSeconds };
    }
}
