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

/**
 * A lost Redis is answered here and not thrown on: every 5xx that is thrown is
 * logged with its stack, and the provider has logged the outage once.
 */
function unavailable(error: unknown): Response {
    if (
        error instanceof AppError &&
        error.status === StatusCode.ServiceUnavailable
    )
        return Response.json(
            {
                title: "Service Unavailable",
                status: error.status,
                detail: error.message,
            },
            {
                status: error.status,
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
        const value = await this.cache.get(key).catch(unavailable);
        if (value instanceof Response) return value;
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
        const failed = await this.cache
            .set(key, value, ttlSeconds)
            .catch(unavailable);
        if (failed) return failed;
        return { key, stored: true, mode: this.cache.mode, ttlSeconds };
    }
}
