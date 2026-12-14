import { RequireAuth, createApp } from "@expressots/core/next";
import { AppModule } from "./app.module";
import { TokenAuth } from "./auth/token.auth";
import { Timing } from "./common/timing.interceptor";

export const app = createApp(AppModule, {
    prefix: "/api",
    authenticate: TokenAuth,
    // Deny by default: every route needs a caller unless it is marked public.
    guards: [RequireAuth()],
    interceptors: [Timing],
});
