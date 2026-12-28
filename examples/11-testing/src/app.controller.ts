import { GET, controller } from "@expressots/core";

@controller("/")
export class AppController {
    @GET("/", { public: true })
    welcome() {
        return {
            message: "ExpressoTS testing example",
            example: "11-testing",
            docs: "https://doc.expresso-ts.com/docs/v5-preview/testing",
        };
    }

    @GET("/health", { public: true })
    health() {
        return { status: "ok", uptime: process.uptime() };
    }
}
