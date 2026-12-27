import { createApp, createModule, requireAuth } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AdminController } from "./admin/admin.controller";
import { AuthController } from "./auth/auth.controller";
import { JwtAuthenticator } from "./auth/jwt.authenticator";
import { DocumentController } from "./documents/document.controller";
import { ENV, env } from "./env";

const AppModule = createModule([
    AuthController,
    AdminController,
    DocumentController,
    { provide: ENV, useValue: env },
]);

export const app = createApp([AppModule], {
    prefix: "/api",
    middleware: [secureHeaders()],
    authenticate: JwtAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
