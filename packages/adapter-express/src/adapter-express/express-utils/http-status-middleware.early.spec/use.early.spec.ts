import "reflect-metadata";
import type { Request, Response } from "express";
import { HTTP_CODE_METADATA } from "../constants";
import { HttpStatusCodeMiddleware } from "../http-status-middleware";

describe("HttpStatusCodeMiddleware", () => {
  beforeEach(() => {
    Reflect.defineMetadata(
      HTTP_CODE_METADATA.httpCode,
      {
        "/items/-get": 206,
        "/users/:id/-get": 200,
      },
      Reflect,
    );
  });

  it("applies explicit status codes and disables freshness for non-200 codes", () => {
    const middleware = new HttpStatusCodeMiddleware("/");
    const req = {
      method: "GET",
      path: "/items",
      headers: { "if-none-match": '"abc"' },
    } as Request;
    const res = { status: jest.fn().mockReturnThis(), statusCode: 200 } as unknown as Response;
    const next = jest.fn();

    middleware.use(req, res, next);

    expect(res.status).toHaveBeenCalledWith(206);
    expect(Object.getOwnPropertyDescriptor(req, "fresh")?.get?.()).toBe(false);
    expect(next).toHaveBeenCalled();
  });

  it("matches parameterized routes and applies default POST status codes", () => {
    const middleware = new HttpStatusCodeMiddleware("/");
    const req = { method: "POST", path: "/missing", headers: {} } as Request;
    const res = { status: jest.fn(), statusCode: 200 } as unknown as Response;

    middleware.use(req, res, jest.fn());

    expect(res.statusCode).toBe(201);
  });

  it("matches dynamic route segments from the status-code mapping", () => {
    const middleware = new HttpStatusCodeMiddleware("/");
    const req = { method: "GET", path: "/users/42", headers: {} } as Request;
    const res = { status: jest.fn().mockReturnThis(), statusCode: 200 } as unknown as Response;

    middleware.use(req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("strips the global prefix before resolving status codes", () => {
    Reflect.defineMetadata(
      HTTP_CODE_METADATA.httpCode,
      {
        "/health/-get": 204,
      },
      Reflect,
    );
    const middleware = new HttpStatusCodeMiddleware("/api");
    const req = { method: "GET", path: "/api/health", headers: {} } as Request;
    const res = { status: jest.fn().mockReturnThis(), statusCode: 200 } as unknown as Response;

    middleware.use(req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(204);
  });

  it("strips conditional headers when req.fresh cannot be overridden", () => {
    const middleware = new HttpStatusCodeMiddleware("/");
    const req = {
      method: "GET",
      path: "/items",
      headers: { "if-none-match": '"abc"', "if-modified-since": "today" },
    } as Request;
    Object.defineProperty(req, "fresh", {
      configurable: false,
      value: true,
    });

    const res = { status: jest.fn().mockReturnThis(), statusCode: 200 } as unknown as Response;
    middleware.use(req, res, jest.fn());

    expect(req.headers["if-none-match"]).toBeUndefined();
    expect(req.headers["if-modified-since"]).toBeUndefined();
  });

  describe("when no route declares a status code", () => {
    beforeEach(() => {
      Reflect.defineMetadata(HTTP_CODE_METADATA.httpCode, {}, Reflect);
    });

    it.each([
      ["GET", 200],
      ["POST", 201],
      ["PUT", 204],
      ["PATCH", 204],
      ["DELETE", 204],
      ["OPTIONS", 200],
    ])("sets the default for %s without looking the path up", (method, expected) => {
      const middleware = new HttpStatusCodeMiddleware("/api");
      // Reading the path would throw: there is nothing to look it up in.
      const req = {
        method,
        headers: {},
        get path(): string {
          throw new Error("the path was read");
        },
      } as unknown as Request;
      const res = { status: jest.fn(), statusCode: 0 } as unknown as Response;
      const next = jest.fn();

      middleware.use(req, res, next);

      expect(res.statusCode).toBe(expected);
      expect(res.status).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledTimes(1);
    });

    it("does the same when no controller has been decorated at all", () => {
      Reflect.deleteMetadata(HTTP_CODE_METADATA.httpCode, Reflect);
      const middleware = new HttpStatusCodeMiddleware("/");
      const req = { method: "POST", path: "/anything", headers: {} } as Request;
      const res = { status: jest.fn(), statusCode: 0 } as unknown as Response;
      const next = jest.fn();

      middleware.use(req, res, next);

      expect(res.statusCode).toBe(201);
      expect(next).toHaveBeenCalledTimes(1);
    });
  });

  describe("the patterns of routes with parameters", () => {
    const request = (path: string): Request => ({ method: "GET", path, headers: {} }) as Request;
    const response = (): Response =>
      ({ status: jest.fn().mockReturnThis(), statusCode: 0 }) as unknown as Response;

    it("are compiled once, not for every request", () => {
      const middleware = new HttpStatusCodeMiddleware("/");
      const compile = jest.spyOn(global, "RegExp");
      try {
        middleware.use(request("/users/1"), response(), jest.fn());
        const afterFirst = compile.mock.calls.length;
        middleware.use(request("/users/2"), response(), jest.fn());
        middleware.use(request("/users/3"), response(), jest.fn());

        expect(afterFirst).toBeGreaterThan(0);
        expect(compile.mock.calls.length).toBe(afterFirst);
      } finally {
        compile.mockRestore();
      }
    });

    it("take in a route that is declared later", () => {
      const middleware = new HttpStatusCodeMiddleware("/");
      const first = response();
      middleware.use(request("/orders/7"), first, jest.fn());
      expect(first.status).not.toHaveBeenCalled();

      // A controller decorated after the first request, as a module
      // loaded on demand is: it adds to the same mapping.
      const mapping = Reflect.getMetadata(HTTP_CODE_METADATA.httpCode, Reflect) as Record<
        string,
        number
      >;
      mapping["/orders/:id/-get"] = 202;

      const second = response();
      middleware.use(request("/orders/7"), second, jest.fn());
      expect(second.status).toHaveBeenCalledWith(202);
    });
  });
});
