import { createApp, createModule } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AppController } from "./app.controller";

const AppModule = createModule([AppController]);

export const app = createApp([AppModule], {
    prefix: "/api",
    middleware: [secureHeaders()],
});
