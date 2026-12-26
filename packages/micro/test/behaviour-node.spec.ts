/**
 * The behaviour and middleware suites again, each request sent over HTTP to a Node server
 * running the application through the Node adapter's light objects, so
 * that path answers as the fetch handler does.
 */

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { MicroApp } from "@expressots/micro";
import { serve } from "../src/node";

const servers = new Map<MicroApp, Promise<Server>>();

(globalThis as { microCall?: unknown }).microCall = async (
  app: MicroApp,
  path: string,
  init?: RequestInit,
): Promise<Response> => {
  let server = servers.get(app);
  if (!server) {
    server = serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
      lightweight: process.env.MICRO_STANDARD !== "1",
    });
    servers.set(app, server);
  }
  const { port } = (await server).address() as AddressInfo;
  return fetch(`http://127.0.0.1:${port}${path}`, init);
};

afterAll(async () => {
  for (const server of servers.values()) {
    const listening = await server;
    listening.closeAllConnections();
    await new Promise((resolve) => listening.close(resolve));
  }
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
require("./behaviour.spec");
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("./middleware.spec");
