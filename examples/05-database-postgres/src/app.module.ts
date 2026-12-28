import { createModule } from "@expressots/core";
import { ENV, env } from "./env";
import { UserController } from "./users/user.controller";

// The providers need no listing: @provideSingleton() binds them.
export const AppModule = createModule([
    UserController,
    { provide: ENV, useValue: env },
]);
