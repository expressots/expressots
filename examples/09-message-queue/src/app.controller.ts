import { controller, Get } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { QueueProvider } from "@providers/queue/queue.provider";

@controller("/")
export class AppController {
    constructor(@inject(QueueProvider) private readonly queue: QueueProvider) {}

    @Get("/")
    welcome() {
        return {
            message: "ExpressoTS message queue example",
            example: "09-message-queue",
            redis: process.env.REDIS_URL ? "configured" : "in-memory fallback",
        };
    }

    @Get("/health")
    health() {
        return {
            status: "ok",
            queue: this.queue.mode,
            uptime: process.uptime(),
        };
    }
}
