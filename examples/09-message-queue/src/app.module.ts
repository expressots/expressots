import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { ENV, env } from "./env";
import { JobController } from "./jobs/job.controller";

export const AppModule = createModule([
    AppController,
    JobController,
    { provide: ENV, useValue: env },
]);
