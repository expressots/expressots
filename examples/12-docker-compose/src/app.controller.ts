import { GET, StatusCode, controller, inject } from "@expressots/core";
import { PostgresProvider } from "./providers/postgres.provider";
import { RedisProvider } from "./providers/redis.provider";

@controller("/")
export class AppController {
    private readonly postgres = inject(PostgresProvider);
    private readonly redis = inject(RedisProvider);

    @GET("/")
    welcome() {
        return {
            message: "ExpressoTS Docker Compose example",
            example: "12-docker-compose",
        };
    }

    // Open to everyone, so it says that something is wrong, and not what.
    @GET("/health")
    async health(): Promise<Response> {
        const answers = await Promise.all([
            this.postgres.ping(),
            this.redis.ping(),
        ]);
        return answers.every(Boolean)
            ? Response.json({ status: "ok" })
            : Response.json(
                  { status: "degraded" },
                  { status: StatusCode.ServiceUnavailable },
              );
    }
}
