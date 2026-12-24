import { micro, validateBody } from "@expressots/adapter-express";
import { loadEnvSync } from "@expressots/core";
import { z } from "zod";

// Loads `.env` when this file is started, and not when a test imports `app`.
// Stays above the first line that reads process.env.
if (require.main === module) loadEnvSync();

/** What POST /echo accepts. */
const EchoSchema = z.object({
    message: z.string().min(1).max(280),
});

export const app = micro({
    showBanner: process.env.NODE_ENV !== "test",
});

// Every failure is answered in one shape, an RFC 9457 problem document:
// an error a route throws, a body that breaks its schema, a missing route.
app.setErrorHandler({ problemJson: true });

app.get("/", () => "Hello from ExpressoTS Micro API!");

app.get("/health", () => ({
    status: "ok",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
}));

// validateBody runs before the handler, which only sees a body that
// satisfies the schema. Anything else is answered with 400.
app.post("/echo", validateBody(EchoSchema), (req) => {
    const { message } = req.body as z.infer<typeof EchoSchema>;
    return { message };
});

// Listen when this file is started (`npm run dev`, `npm run prod`), and
// not when a test imports `app` to listen on a port of its own.
if (require.main === module) {
    const port = Number(process.env.PORT) || 3000;
    void app.listen(port, {
        appName: "ExpressoTS Micro",
        appVersion: "1.0.0",
    });
}
