import "./env"; // stays first, with the empty line: loads .env before any other file

import { bootstrap } from "@expressots/core";
import { App } from "./app";

/**
 * Entry point.
 *
 * `bootstrap(App)` builds the AppContainer, runs the `AppExpress`
 * lifecycle hooks (`globalConfiguration` → `configureServices` →
 * `postServerInitialization`), starts the HTTP server, and wires up
 * graceful shutdown on SIGINT / SIGTERM.
 *
 * See https://doc.expresso-ts.com/docs/core/bootstrap for the full reference.
 */
void bootstrap(App);
