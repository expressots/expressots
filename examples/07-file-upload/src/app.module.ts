import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { ENV, env } from "./env";
import { UploadController } from "./upload/upload.controller";

export const AppModule = createModule([
    AppController,
    UploadController,
    { provide: ENV, useValue: env },
]);
