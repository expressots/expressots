import { GET, controller, inject } from "@expressots/core";
import { CacheProvider } from "./providers/cache.provider";

@controller("/")
export class AppController {
    private readonly cache = inject(CacheProvider);

    @GET("/")
    welcome() {
        return {
            message: "ExpressoTS Redis cache example",
            example: "10-redis-cache",
            cacheMode: this.cache.mode,
        };
    }

    // 200 also without Redis: an application should outlive its cache.
    @GET("/health")
    async health() {
        const healthy = await this.cache.ping();
        return {
            status: healthy ? "ok" : "degraded",
            cache: { mode: this.cache.mode, healthy },
            uptime: process.uptime(),
        };
    }
}
