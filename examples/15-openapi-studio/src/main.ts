import { serve } from "@expressots/micro/node";
import { app } from "./app";

const port = Number(process.env.PORT ?? 3000);

serve(app, { port }).then(() => {
    if ((process.env.NODE_ENV || "production") !== "production")
        console.log(`Listening on http://localhost:${port}/api`);
});
