import { serve } from "@expressots/micro/node";
import { app } from "./app";

const port = Number(process.env.PORT ?? 3000);

// Runs the providers' bootstrap(), then listens. In development, with
// @expressots/studio-agent installed, it also starts the Studio agent.
// In production it logs its start itself, as a line of JSON.
serve(app, { port }).then(() => {
    if (process.env.NODE_ENV !== "production")
        console.log(`Listening on http://localhost:${port}/api`);
});
