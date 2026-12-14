import { createModule } from "@expressots/core/next";
import { HealthController } from "./health.controller";

export const AppModule = createModule([HealthController]);
