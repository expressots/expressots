import { createApp, requireAuth } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { AppModule } from "./app.module";
import { AccountAuthenticator } from "./auth/account.authenticator";
import { auth } from "./auth/auth";
import { UserModule } from "./users/user.module";

export const app = createApp([AppModule, UserModule, auth.module], {
    prefix: "/api",
    middleware: [secureHeaders()],
    authenticate: AccountAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
