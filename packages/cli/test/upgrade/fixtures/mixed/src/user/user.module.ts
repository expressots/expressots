import { CreateModule } from "@expressots/core";
import { Greeter } from "./user-created";
import { UserController, Users } from "./user.controller";

export const UserModule = CreateModule([UserController, Users, Greeter]);
