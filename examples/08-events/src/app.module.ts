import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { WelcomeEmailHandler } from "./events/welcome-email.handler";
import { UserController } from "./users/user.controller";

// An event handler is listed, so the application knows it. The service and
// the mailer need no listing: @provideSingleton() binds them.
export const AppModule = createModule([
    AppController,
    UserController,
    WelcomeEmailHandler,
]);
