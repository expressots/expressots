import { createModule } from "@expressots/core";
import { ENV, env } from "./env";
import { HealthController } from "./health.controller";

export const AppModule = createModule([
    HealthController,
    { provide: ENV, useValue: env },
]);
