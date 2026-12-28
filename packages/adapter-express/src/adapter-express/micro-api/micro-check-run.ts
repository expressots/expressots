// Check runs for micro APIs.
//
// `expressots check` starts an application with EXPRESSOTS_CHECK=1 and
// expects it to stop before it listens. A micro API has no container to
// resolve, so what a check run verifies is smaller: the file loads and
// its routes register. What matters as much is what it must not do,
// which is open a port.

import { Logger, reportCheckResult } from "@expressots/core";
import type express from "express";
import { exitProcess } from "../express-utils/exit-process.js";

interface RouterLayer {
  route?: { methods?: Record<string, boolean> };
  handle?: { stack?: Array<RouterLayer> };
}

/** Count the routes in a router's stack, mounted routers included. */
function countRoutes(stack: Array<RouterLayer> | undefined): number {
  let total = 0;
  for (const layer of stack ?? []) {
    if (layer.route) {
      total += Object.keys(layer.route.methods ?? {}).length || 1;
    } else if (layer.handle?.stack) {
      total += countRoutes(layer.handle.stack);
    }
  }
  return total;
}

/**
 * End a check run of a micro API: report the routes that registered and
 * exit without listening.
 *
 * @param app - The Express application, with its routes registered.
 * @returns A promise that never settles; the process exits instead.
 */
export function finishMicroCheckRun(app: express.Application): Promise<never> {
  const router = (app as unknown as { router?: { stack?: Array<RouterLayer> } }).router;
  const routes = countRoutes(router?.stack);

  reportCheckResult({
    ok: true,
    routes,
    durationMs: Math.round(process.uptime() * 1000),
  });
  new Logger().info(
    `Check passed: ${routes} ${routes === 1 ? "route" : "routes"} registered. No port was opened.`,
    "check",
  );
  // Exit once that line is written: a pipe may still be holding it.
  return new Promise<never>(() => {
    process.stdout.write("", () => exitProcess(0));
  });
}
