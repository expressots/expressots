import "reflect-metadata";
import type { NextFunction, Request, Response } from "express";
import { Logger } from "../provider/logger/logger.provider";
import { ExpressoMiddleware, Middleware } from "./middleware-service";

class Tag extends ExpressoMiddleware {
  use(_request: Request, _response: Response, next: NextFunction): void {
    next();
  }
}
const tagged = () =>
  function tagged(_q: Request, _s: Response, next: NextFunction): void {
    next();
  };

let middleware: Middleware;
let warn: jest.SpyInstance;
const names = () => middleware.getMiddlewarePipeline().map((m) => m.name);
const warnings = () => warn.mock.calls.map(([text]) => text as string);

beforeEach(() => {
  warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  middleware = new Middleware();
});
afterEach(() => warn.mockRestore());

describe("a middleware that is added beside another", () => {
  it("is kept when only its function's or its class's name is the same", () => {
    const added = [tagged(), tagged(), new Tag(), new Tag(), tagged()];
    for (const each of added) middleware.add(each);
    expect(middleware.getMiddlewarePipeline().map((m) => m.middleware)).toEqual(
      added,
    );
    expect(names()).toEqual([
      "tagged",
      "tagged (2)",
      "Tag",
      "Tag (2)",
      "tagged (3)",
    ]);
    expect(warnings()).toEqual([]);
  });

  it("is left out when it is the very same, for the same path", () => {
    const [known, other] = [tagged(), tagged()];
    middleware.add(known);
    middleware.add(known);
    middleware.add({ path: "/a", middlewares: [known, known] });
    middleware.add({ path: "a/", middlewares: [known, other] });
    middleware.add({ path: "/a", middlewares: [known, other] });
    middleware.add({ path: "/b", middlewares: [known] });
    expect(
      middleware
        .getMiddlewarePipeline()
        .slice(1)
        .map((m) => (m.middleware as { middlewares: unknown }).middlewares),
    ).toEqual([[known], [other], [known]]);
    expect(warnings()).toEqual([
      "[tagged] already exists. Skipping...",
      "[tagged] already exists for the path /a. Skipping...",
      "[tagged] already exists for the path a/. Skipping...",
      "[tagged] already exists for the path /a. Skipping...",
      "[tagged] already exists for the path /a. Skipping...",
    ]);
  });

  it("can be added again after its removal, and leaves the entry it came in as it was", () => {
    const known = tagged();
    const entry = { path: "/a", middlewares: [known, tagged()] };
    middleware.add({ path: "/a", middlewares: [known] });
    middleware.add(entry);
    expect(entry.middlewares).toHaveLength(2);
    expect(middleware.remove("/a")).toBe(true);
    middleware.add({ path: "/a", middlewares: [known] });
    expect(names()).toEqual(["/a (2)", "/a"]);
  });
});
