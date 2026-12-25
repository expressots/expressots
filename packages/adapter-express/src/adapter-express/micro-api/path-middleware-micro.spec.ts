// The middleware of a path in an application built with createMicroAPI().

import "reflect-metadata";
import { FrameworkError, Logger } from "@expressots/core";
import type { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createMicroAPI } from "./application-express-micro";

const mark = (_request: Request, response: Response, next: NextFunction): void => {
  response.append("x-ran", "yes");
  next();
};

let server: Server | undefined;

async function serve(prefix: string | undefined, path: unknown) {
  const api = createMicroAPI();
  if (prefix !== undefined) api.setGlobalRoutePrefix(prefix);
  const app = api.build();
  app.Middleware.add({ path: path as string, middlewares: [mark] });
  app.Route.get("/admin", () => "admin");
  app.Route.get("/administrator", () => "one");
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
});
afterEach(async () => {
  jest.restoreAllMocks();
  await new Promise((done) => (server ? server.close(done) : done(undefined)));
  server = undefined;
});

it.each([
  [undefined, "/admin", ""],
  ["/", "admin", ""],
  ["/api", "/admin", "/api"],
  ["/api/", "admin/", "/api"],
  ["api", "/admin", "/api"],
  ["/api", "/api/admin", "/api"],
])("with the prefix %s and the path %s it runs once", async (prefix, path, base) => {
  const ask = await serve(prefix, path);
  expect(await ask(`${base}/admin`)).toEqual([200, "yes"]);
  expect(await ask(`${base}/administrator`)).toEqual([200, null]);
});

it.each([
  [undefined, ["/admin", "/x"]],
  ["/", /^\/admin$/],
  ["/", /^\/(admin|x)$/],
  ["/", "*rest"],
  ["/", "{*rest}"],
])("with the prefix %s it runs once for %s, as Express reads it", async (prefix, path) => {
  const ask = await serve(prefix, path);
  expect(await ask("/admin")).toEqual([200, "yes"]);
  const all = typeof path === "string";
  expect(await ask("/administrator")).toEqual([200, all ? "yes" : null]);
});

it.each([
  ["/api", "{*rest}", "/api"],
  ["/api", "*rest", "/api"],
  ["/:tenant", "{*rest}", "/acme"],
  ["/:tenant", "*rest", "/acme"],
])("with the prefix %s it runs once for all with %s", async (prefix, path, base) => {
  const ask = await serve(prefix, path);
  expect(await ask(`${base}/admin`)).toEqual([200, "yes"]);
  expect((await ask("/elsewhere"))[1]).toBe("yes");
});

it("refuses a path Express cannot read", async () => {
  await expect(serve(undefined, "/files/*")).rejects.toThrow(FrameworkError);
});
