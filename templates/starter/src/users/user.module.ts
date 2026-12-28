import { createModule } from "@expressots/core";
import { UserController } from "./user.controller";

// The use case and the repository need no listing: @provideSingleton() binds them.
export const UserModule = createModule([UserController]);
