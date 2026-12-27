import { createApp, createModule } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AppController } from "./app.controller";

export const app = createApp([createModule([AppController])], {
    prefix: "/api",
    middleware: [secureHeaders()],
});
