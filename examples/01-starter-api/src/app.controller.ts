import { controller, GET } from "@expressots/core";

// `public: true` says that a route is meant to be open to everyone.
@controller("/")
export class AppController {
    @GET("/", { public: true })
    welcome(): { message: string; example: string; docs: string } {
        return {
            message: "Hello from ExpressoTS v5!",
            example: "01-starter-api",
            docs: "https://doc.expresso-ts.com/docs/v5-preview/overview",
        };
    }

    @GET("/health", { public: true })
    health(): { status: string; uptime: number } {
        return { status: "ok", uptime: process.uptime() };
    }
}
