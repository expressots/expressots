import { GET, controller, inject } from "@expressots/core";
import { QueueProvider } from "./providers/queue.provider";

// `public: true` says that a route is meant to be open to everyone.
@controller("/")
export class AppController {
    private readonly queue = inject(QueueProvider);

    @GET("/", { public: true })
    welcome(): Record<string, string> {
        return {
            message: "ExpressoTS message queue example",
            example: "09-message-queue",
            redis:
                this.queue.mode === "redis"
                    ? "configured"
                    : "in-memory fallback",
        };
    }

    @GET("/health", { public: true })
    health(): { status: string; queue: string; uptime: number } {
        return {
            status: "ok",
            queue: this.queue.mode,
            uptime: process.uptime(),
        };
    }
}
