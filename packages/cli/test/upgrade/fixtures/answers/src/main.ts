import { bootstrap, loadEnvSync } from "@expressots/core";
import { App } from "./app";

/** The entry point. */
loadEnvSync();

void bootstrap(App, { port: Number(process.env.PORT ?? 3000), appName: "Shop" });
