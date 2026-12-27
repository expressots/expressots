// What `this.Middleware.add()` takes, in an application built with
// createMicroAPI(): each kind runs, in the order it was added.

import "reflect-metadata";
import { ExpressoMiddleware, Logger } from "@expressots/core";
import type { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createMicroAPI } from "./application-express-micro";

const note =
  (name: string) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    res.append("x-ran", name);
    next();
  };

class Tenant extends ExpressoMiddleware {
  private readonly tenant = "acme";
  use(_req: Request, res: Response, next: NextFunction): void {
    res.append("x-ran", this.tenant);
    next();
  }
}
class Closed extends ExpressoMiddleware {
  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (req.path === "/closed") res.status(401).json({ error: "Unauthorized" });
    else if (req.path === "/broken") throw new Error("broken");
    else next();
  }
}
class Handling {
  handler = note("handler");
}
class Settings {
  readonly limit = 5;
}

let server: Server | undefined;
let warned: jest.SpyInstance;

async function serve(...middlewares: Array<unknown>) {
  const api = createMicroAPI();
  const app = api.build();
  for (const one of middlewares) app.Middleware.add(one as ExpressoMiddleware);
  for (const path of ["/open", "/closed", "/broken"]) app.Route.get(path, () => "answer");
  await app.listen(0);
  server = api.getHttpServer();
  const { port } = server.address() as AddressInfo;
  return async (at: string) => {
    const answer = await fetch(`http://127.0.0.1:${port}${at}`);
    return [answer.status, answer.headers.get("x-ran")];
  };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, "info").mockImplementation(() => {});
  jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  jest.restoreAllMocks();
  await new Promise((done) => (server ? server.close(done) : done(undefined)));
  server = undefined;
});

it("runs each kind once, in the order it was added", async () => {
  const ask = await serve(
    note("first"),
    new Tenant(),
    { path: "/open", middlewares: [note("path")] },
    new Handling(),
    note("last"),
  );

  expect(await ask("/open")).toEqual([200, "first, acme, path, handler, last"]);
  expect(warned).not.toHaveBeenCalled();
});

it("an ExpressoMiddleware can answer, and its error is answered", async () => {
  const ask = await serve(new Closed(), note("behind"));

  expect(await ask("/open")).toEqual([200, "behind"]);
  expect(await ask("/closed")).toEqual([401, null]);
  expect(await ask("/broken")).toEqual([500, null]);
});

it("names what it cannot run", async () => {
  const ask = await serve(new Settings(), { path: "/open", middlewares: [new Settings()] });

  expect(await ask("/open")).toEqual([200, null]);
  const message = "Middleware Settings does not have a 'use' or 'handler' method";
  expect(warned.mock.calls).toEqual([
    [message, "micro"],
    [message, "micro"],
  ]);
});
