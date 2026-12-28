import { createModule } from "@expressots/core";
import { UserController } from "./users/user.controller";

// The repository needs no listing: @provideSingleton() binds it.
export const AppModule = createModule([UserController]);
