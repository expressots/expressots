import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { CacheController } from "./cache/cache.controller";
import { ENV, env } from "./env";

export const AppModule = createModule([
    AppController,
    CacheController,
    { provide: ENV, useValue: env },
]);
