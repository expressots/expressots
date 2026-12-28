import { serve } from "@expressots/micro/node";
import { app } from "./app";
import { env } from "./env";

const port = env.PORT;

// Runs the providers' bootstrap(), then listens; SIGTERM and SIGINT finish the
// open requests, then run shutdown(). In production it logs its own start.
serve(app, { port }).then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${port}/api`);
});
