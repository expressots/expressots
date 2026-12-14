import { createApp, requireAuth } from "@expressots/core/next";
import { AppModule } from "./app.module";
import { AuditModule } from "./audit/audit.module";
import { TokenAuthenticator } from "./auth/token.authenticator";
import { TimingInterceptor } from "./common/timing.interceptor";
import { UserModule } from "./users/user.module";

export const app = createApp([AppModule, UserModule, AuditModule], {
    prefix: "/api",
    authenticate: TokenAuthenticator,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [requireAuth()],
    interceptors: [TimingInterceptor],
});
