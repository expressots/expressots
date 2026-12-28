import { createApp, requireAuth } from "@expressots/core";
import { secureHeaders } from "@expressots/micro/middleware";
import { rateLimit } from "@expressots/micro/node";
import { AppModule } from "./app.module";
import { AccountAuthenticator } from "./auth/account.authenticator";
import { auth } from "./auth/auth";
import { UserModule } from "./users/user.module";

// 100 requests a minute for each client, then 429.
const limit = rateLimit();

export const app = createApp([AppModule, UserModule, auth.module], {
    prefix: "/api",
    middleware: [
        secureHeaders(),
        // The sign-in's routes only. With the `i`: routes match in any case.
        (request, ctx, next) =>
            /^\/api\/auth\//i.test(ctx.url.pathname)
                ? limit(request, ctx, next)
                : next(),
    ],
    authenticate: AccountAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
});
