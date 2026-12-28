import { createApp, createModule } from "@expressots/core";
import { requestLog, secureHeaders } from "@expressots/micro/middleware";
import { DemoController } from "./demo/demo.controller";
import { timing } from "./interceptors/timing.interceptor";
import { responseTime } from "./middleware/response-time";

const AppModule = createModule([DemoController]);

export const app = createApp([AppModule], {
    prefix: "/api",
    // Around every request, 404s too. requestLog() first: it logs what is
    // answered after it.
    middleware: [requestLog(), responseTime, secureHeaders()],
    // Around every handler, once the guards and schemas let the request in.
    interceptors: [timing],
});
