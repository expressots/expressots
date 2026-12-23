import { bootstrap, loadEnvSync } from "@expressots/core";
import { App } from "./app";

loadEnvSync();

void bootstrap(App, { port: Number(process.env.PORT ?? 3000) });
