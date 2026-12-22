import { createApp, requireAuth } from "@expressots/core/next";
import { AppModule } from "./app.module";
import { auth } from "./auth/auth";
import { UserModule } from "./users/user.module";

export const app = createApp([AppModule, UserModule, auth.module], {
    prefix: "/api",
    authenticate: auth.authenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
