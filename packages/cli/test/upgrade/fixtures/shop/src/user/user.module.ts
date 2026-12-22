import { type ContainerModule, CreateModule } from "@expressots/core";
import { UserController } from "./user.controller";

export const UserModule: ContainerModule = CreateModule([UserController]);
