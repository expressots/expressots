import { GET, controller } from "@expressots/core";

// `public: true` says that a route is meant to be open to everyone.
@controller("/")
export class AppController {
    @GET("/health", { public: true })
    health(): { status: string; uptime: number } {
        return { status: "ok", uptime: process.uptime() };
    }
}
