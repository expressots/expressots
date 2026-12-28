import { serve } from "@expressots/micro/node";
import { app } from "./app";
import { env } from "./env";

// Runs the providers' bootstrap(), then listens: without its database the
// application logs why and exits with 1. In production, which an unset
// NODE_ENV is too, serve() logs its start itself.
serve(app, { port: env.PORT }).then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${env.PORT}/api`);
});
