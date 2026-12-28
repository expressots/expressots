import { createApp } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AppModule } from "./app.module";

export const app = createApp([AppModule], {
    prefix: "/api",
    middleware: [secureHeaders()],
});
