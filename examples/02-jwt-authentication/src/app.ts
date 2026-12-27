import { createApp, createModule, requireAuth } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AuthController } from "./auth/auth.controller";
import { JwtAuthenticator } from "./auth/jwt.authenticator";
import { ENV, env } from "./env";
import { UserController } from "./users/user.controller";

const AppModule = createModule([
    AuthController,
    UserController,
    { provide: ENV, useValue: env },
]);

export const app = createApp([AppModule], {
    prefix: "/api",
    middleware: [secureHeaders()],
    authenticate: JwtAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
