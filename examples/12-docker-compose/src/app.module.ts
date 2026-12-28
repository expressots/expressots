import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { ENV, env } from "./env";

export const AppModule = createModule([
    AppController,
    { provide: ENV, useValue: env },
]);
