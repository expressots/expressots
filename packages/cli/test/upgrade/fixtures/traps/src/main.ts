import { bootstrap } from "@expressots/core";
import { App } from "./app";

void bootstrap(App, { port: Number(process.env.PORT ?? 3000) });
