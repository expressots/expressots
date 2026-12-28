import { createApp, requireAuth } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AppModule } from "./app.module";
import { TokenAuthenticator } from "./auth/token.authenticator";

export const app = createApp([AppModule], {
    prefix: "/api",
    middleware: [secureHeaders()],
    authenticate: TokenAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
