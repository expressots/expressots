import { serve } from "@expressots/micro/node";
import { app } from "./app";

const port = Number(process.env.PORT ?? 3000);

// Starts the providers' onBootstrap(), then listens. In development, with
// @expressots/studio-agent installed, it also starts the Studio agent.
serve(app, { port }).then(() =>
    console.log(`Listening on http://localhost:${port}/api`),
);
