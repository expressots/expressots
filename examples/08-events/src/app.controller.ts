import { GET, controller } from "@expressots/core";

// `public: true` says that a route is meant to be open to everyone.
@controller("/")
export class AppController {
    @GET("/", { public: true })
    welcome(): Record<string, string> {
        return {
            message: "ExpressoTS events example",
            example: "08-events",
            docs: "https://doc.expresso-ts.com/docs/v5-preview/interceptors-events",
        };
    }

    @GET("/health", { public: true })
    health(): { status: string; uptime: number } {
        return { status: "ok", uptime: process.uptime() };
    }
}
