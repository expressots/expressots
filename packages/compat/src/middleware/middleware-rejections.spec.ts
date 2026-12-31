// A middleware whose promise rejects, over HTTP, inside each helper that calls
// a middleware for the application: the request is answered with 500, the
// handler does not run, and the next request is answered.

import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
// The tests of this package get a stand-in for "express"; this is the real one.
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express/index.js";
import { Logger } from "../provider/logger/logger.provider";
import { MiddlewareProfiler } from "./middleware-profiler";
import {
  getMiddlewareRegistry,
  resetMiddlewareRegistry,
} from "./middleware-registry";
import { Middleware } from "./middleware-service";
import { compose, parallel, timeout, use, when } from "./middleware-utils";

/** Goes on, or rejects as the request's `?do=` says. */
function act(request: Request, _response: Response, next: NextFunction) {
  if (request.query.do === "at-once") throw undefined;
  const later = async (): Promise<void> => {
    await new Promise((resolve) => setImmediate(resolve));
    if (request.query.do === "error") throw new Error("the store is down");
    if (request.query.do === "nothing") throw undefined;
    if (/^route/.test(String(request.query.do))) throw request.query.do;
    if (request.query.do === "skip") return next("route");
    if (request.query.do !== "library") next();
  };
  const work = later();
  if (request.query.do !== "library") return work;
  // The promise of another library: `then` is all it has to have.
  return {
    then: (_: unknown, rejected: (error: Error) => void) =>
      void work.then(() => rejected(new Error("the library failed"))),
  } as unknown as Promise<void>;
}

const profiler = (enabled: boolean) =>
  new MiddlewareProfiler({ enabled }).wrap("act", act);

const conditional = (condition: () => unknown) => {
  const middleware = new Middleware();
  middleware.addConditional({
    name: "act",
    middleware: act,
    condition: condition as () => boolean,
  });
  return middleware.getMiddlewarePipeline()[0]
    .middleware as express.RequestHandler;
};

const later = (value: unknown) => (async () => value) as () => never;
const rejects = (() => Promise.reject(undefined)) as () => never;

const ways: Record<string, express.RequestHandler | express.RequestHandler[]> =
  {
    "use(), one": use("one"),
    "use(), a list": use("list"),
    "compose()": compose((_q, _s, next) => next(), act),
    "when()": when(() => true, act),
    "when(), a condition with a promise": when(later(true), act),
    "timeout()": timeout(1_000, act),
    "a profiler that is on": profiler(true),
    "a profiler that is off": profiler(false),
    "addConditional()": conditional(() => true),
    "addConditional(), a condition with a promise": conditional(later(true)),
  };

const pathOf = (name: string) => `/${name.replace(/\W+/g, "-")}`;

let server: Server;
const handled = jest.fn();
const unhandled = jest.fn();
let logged: jest.SpyInstance;

const call = async (name: string, act = "") => {
  const { port } = server.address() as AddressInfo;
  // Without an answer the call ends here, and the test says so.
  const response = await fetch(
    `http://127.0.0.1:${port}${pathOf(name)}?do=${act}`,
    { signal: AbortSignal.timeout(2_000) },
  ).catch((error: Error) => error.name);
  return typeof response === "string" ? response : response.status;
};

beforeAll(async () => {
  process.on("unhandledRejection", unhandled);
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  getMiddlewareRegistry().register("one", act);
  getMiddlewareRegistry().register("list", [(_q, _s, next) => next(), act]);

  const app = express();
  const route = (name: string, ...middleware: express.RequestHandler[]) =>
    app.get(pathOf(name), ...middleware, (_q, response) => {
      handled();
      response.end();
    });
  for (const [name, middleware] of Object.entries(ways)) {
    route(name, ...[middleware].flat());
  }
  route("parallel", parallel(act));
  route("when false", when(later(false), act));
  route("when rejects", when(rejects, act));
  route("conditional false", conditional(later(false)));
  route("conditional rejects", conditional(rejects));
  app.use(((_error, _request, response, _next) => {
    response.status(500).end();
  }) as express.ErrorRequestHandler);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
  process.off("unhandledRejection", unhandled);
  resetMiddlewareRegistry();
  jest.restoreAllMocks();
});

beforeEach(() => {
  for (const mock of [handled, unhandled, logged]) mock.mockClear();
});

describe("a middleware whose promise rejects", () => {
  it.each(Object.keys(ways))("%s: is answered with 500", async (name) => {
    for (const failure of [
      "at-once",
      "error",
      "nothing",
      "library",
      "route",
      "router",
    ]) {
      expect([failure, await call(name, failure)]).toEqual([failure, 500]);
    }
    expect(handled).not.toHaveBeenCalled();
    expect(await call(name)).toBe(200);
    expect(handled).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it.each(Object.keys(ways))(
    '%s: next("route") of the middleware leaves the route',
    async (name) => {
      expect(await call(name, "skip")).toBe(404);
      expect(handled).not.toHaveBeenCalled();
    },
  );

  it("parallel(): is logged, and the request is answered", async () => {
    for (const failure of ["error", "nothing", "library"]) {
      logged.mockClear();
      expect(await call("parallel", failure)).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(logged).toHaveBeenCalledTimes(1);
    }
    logged.mockClear();
    expect(await call("parallel")).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(logged).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe("a condition that returns a promise", () => {
  it.each(["when", "conditional"])("%s: is waited for", async (name) => {
    // The middleware would answer 500; a condition that is not met skips it.
    expect(await call(`${name} false`, "error")).toBe(200);
    expect(handled).toHaveBeenCalledTimes(1);
    handled.mockClear();
    expect(await call(`${name} rejects`)).toBe(500);
    expect(handled).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
