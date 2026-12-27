import { serve } from "@expressots/micro/node";
import { app } from "./app";
import { env } from "./env";

const port = env.PORT;

// In production, which an unset NODE_ENV is too, serve() logs the start itself.
serve(app, { port }).then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${port}/api`);
});
