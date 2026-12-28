import { createModule } from "@expressots/core";
import { MeController } from "./me.controller";

export const UserModule = createModule([MeController]);
