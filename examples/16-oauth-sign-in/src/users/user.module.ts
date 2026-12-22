import { createModule } from "@expressots/core/next";
import { MeController } from "./me.controller";

export const UserModule = createModule([MeController]);
