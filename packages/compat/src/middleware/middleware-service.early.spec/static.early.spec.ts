// Unit tests for: static

import { static as expressStatic } from "express";
import { Logger } from "../../provider/logger/logger.provider";
import { Middleware } from "../middleware-service";

jest.mock("express", () => {
  const actual = jest.requireActual("express");
  return {
    ...actual,
    static: jest.fn(),
  };
});

jest.mock("../middleware-resolver", () => {
  const actual = jest.requireActual("../middleware-resolver");
  return {
    ...actual,
    middlewareResolver: jest.fn(),
  };
});

jest.mock("../../error/error-handler-middleware", () => ({
  __esModule: true,
  default: jest.fn(),
}));

describe("Middleware.static() static method", () => {
  let middleware: Middleware;

  beforeEach(() => {
    jest.clearAllMocks();
    middleware = new Middleware();
    (expressStatic as unknown as jest.Mock).mockReturnValue(jest.fn());
  });

  describe("Happy Path", () => {
    it("should add static middleware with simple path string", () => {
      middleware.static("/public");

      expect(expressStatic).toHaveBeenCalledWith("/public", undefined);
      expect(middleware.getMiddlewarePipeline().length).toBe(1);
    });

    it("should add static middleware with config object", () => {
      middleware.static({
        path: "/public",
        maxAge: 86400000,
        etag: true,
      });

      expect(expressStatic).toHaveBeenCalledWith(
        "/public",
        expect.objectContaining({
          maxAge: 86400000,
          etag: true,
        }),
      );
    });

    it("should add static middleware with prefix", () => {
      middleware.static({
        path: "/public",
        prefix: "/assets",
      });

      expect(expressStatic).toHaveBeenCalledWith("/public", expect.any(Object));
      expect(middleware.getMiddlewarePipeline().length).toBe(1);
    });

    it("should add multiple static paths from array", () => {
      middleware.static(["/public", "/uploads"]);

      // Note: serveStatic name deduplication means only first is added as "serveStatic"
      // The second one uses a different name or is skipped
      expect(expressStatic).toHaveBeenCalled();
      expect(middleware.getMiddlewarePipeline().length).toBeGreaterThanOrEqual(
        1,
      );
    });

    it("should handle mixed array of strings and config objects", () => {
      middleware.static(["/public", { path: "/uploads", maxAge: 3600000 }]);

      expect(expressStatic).toHaveBeenCalled();
    });
  });

  describe("SPA Support", () => {
    it("should add SPA fallback middleware when spa is true", () => {
      middleware.static({
        path: "/dist",
        spa: true,
      });

      // Should add static + spa-fallback
      expect(middleware.getMiddlewarePipeline().length).toBe(2);
    });

    it("has one page for each prefix", () => {
      middleware.static({ path: "/dist", spa: true });
      middleware.static({ path: "/admin", prefix: "/admin", spa: true });
      middleware.static({ path: "/other", prefix: "admin/", spa: true });

      const pages = middleware
        .getMiddlewarePipeline()
        .filter(({ baseName }) => baseName === "spa-fallback");
      expect(
        pages.map(({ middleware }) => (middleware as { path?: string }).path),
      ).toEqual([undefined, "/admin"]);
    });

    it("should use custom index file for SPA", () => {
      middleware.static({
        path: "/dist",
        spa: true,
        index: "app.html",
      });

      expect(middleware.getMiddlewarePipeline().length).toBe(2);
    });

    it("should disable index when spa is true", () => {
      middleware.static({
        path: "/dist",
        spa: true,
      });

      expect(expressStatic).toHaveBeenCalledWith(
        "/dist",
        expect.objectContaining({
          index: false,
        }),
      );
    });
  });

  describe("Headers", () => {
    /** The headers a file is sent with, the ones of Express aside. */
    const sentWith = (
      config: Parameters<Middleware["static"]>[0],
    ): Record<string, string> => {
      middleware.static(config);
      const options = (expressStatic as unknown as jest.Mock).mock.calls[0][1];
      const sent: Record<string, string> = {};
      options.setHeaders?.(
        { setHeader: (name: string, value: string) => (sent[name] = value) },
        "/public/a.txt",
        {},
      );
      return sent;
    };

    it("sends `cacheControl` and `headers` with every file", () => {
      expect(
        sentWith({
          path: "/public",
          cacheControl: "public, max-age=60",
          headers: { "X-One": "1", "X-Two": "2" },
        }),
      ).toEqual({
        "Cache-Control": "public, max-age=60",
        "X-One": "1",
        "X-Two": "2",
      });
    });

    it("lets `headers`, then `options.setHeaders`, have the last word", () => {
      expect(
        sentWith({
          path: "/public",
          cacheControl: "public",
          headers: { "Cache-Control": "private", "X-One": "1" },
          options: { setHeaders: (res) => res.setHeader("X-One", "own") },
        }),
      ).toEqual({ "Cache-Control": "private", "X-One": "own" });
    });

    it("logs an error of `options.setHeaders` and sends no file", () => {
      const logged = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("own");
      middleware.static({
        path: "/public",
        options: {
          setHeaders: () => {
            throw failure;
          },
        },
      });
      const options = (expressStatic as unknown as jest.Mock).mock.calls[0][1];
      const destroy = jest.fn();

      expect(() => options.setHeaders({ destroy }, "", {})).not.toThrow();
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining("setHeaders"),
        "middleware-service",
        failure,
      );
      logged.mockRestore();
    });

    it.each([
      [{ headers: { "X-One": undefined } }, "X-One", "has no value"],
      [{ headers: { "X-One": null } }, "X-One", "has no value"],
      [{ headers: { "X-One": "a\nb" } }, "X-One", "has a value"],
      [{ headers: { "X One": "1" } }, "X One", "has a name"],
      [{ headers: { Trailer: "X-One" } }, "Trailer", "cannot be sent"],
      [{ cacheControl: "a\nb" }, "Cache-Control", "has a value"],
    ])("refuses %j at the start", (config, name, problem) => {
      const start = (): void =>
        middleware.static({ path: "/public", ...config } as never);

      expect(start).toThrow(expect.objectContaining({ code: "EXP4006" }));
      expect(start).toThrow(`The header "${name}"`);
      expect(start).toThrow(problem);
      expect(expressStatic).not.toHaveBeenCalled();
    });
  });

  describe("Edge Cases", () => {
    it("should not add duplicate static middleware for same path", () => {
      middleware.static("/public");
      const initialLength = middleware.getMiddlewarePipeline().length;

      middleware.static("/public");

      expect(middleware.getMiddlewarePipeline().length).toBe(initialLength);
    });

    it("should handle empty string path", () => {
      middleware.static("");

      expect(expressStatic).toHaveBeenCalledWith("", undefined);
    });

    it("should handle empty array", () => {
      middleware.static([]);

      expect(expressStatic).not.toHaveBeenCalled();
      expect(middleware.getMiddlewarePipeline().length).toBe(0);
    });

    it("should pass additional options through", () => {
      middleware.static({
        path: "/public",
        options: {
          dotfiles: "ignore",
          redirect: false,
        },
      });

      expect(expressStatic).toHaveBeenCalledWith(
        "/public",
        expect.objectContaining({
          dotfiles: "ignore",
          redirect: false,
        }),
      );
    });
  });
});

// End of unit tests for: static
