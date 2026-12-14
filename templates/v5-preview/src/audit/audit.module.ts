import { createModule } from "@expressots/core/next";
import { AdminController } from "./admin.controller";
import { UserCreatedHandler } from "./user-created.handler";

// An event handler is listed, so the application knows it.
export const AuditModule = createModule([AdminController, UserCreatedHandler]);
