import { serve } from "@expressots/micro/node";
import { app } from "./app";
import { env } from "./env";

const port = env.PORT;

// Runs the providers' bootstrap(), then listens. In development, with
// @expressots/studio-agent installed, it also starts the Studio agent.
// In production, which an unset NODE_ENV is too, it logs its start itself,
// as a line of JSON.
serve(app, { port }).then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${port}/api`);
});
