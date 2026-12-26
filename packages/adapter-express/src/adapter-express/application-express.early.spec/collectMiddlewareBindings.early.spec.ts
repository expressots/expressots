import express from "express";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppExpress } from "../application-express";
import {
  getControllerMetadata,
  getControllerMethodMetadata,
  getControllersFromMetadata,
} from "../express-utils/utils";

jest.mock("../express-utils/utils.js", () => ({
  getControllersFromMetadata: jest.fn(),
  getControllerMetadata: jest.fn(),
  getControllerMethodMetadata: jest.fn(),
}));

class AuthMiddleware {}

/**
 * These tests hand the application a made-up list of loaded controllers,
 * with no module behind it, so it is told to serve whatever is loaded.
 */
function serveEveryLoadedController(app: AppExpress): AppExpress {
  (app as unknown as { controllerSource: string }).controllerSource = "discovered";
  return app;
}

describe("AppExpress.collectMiddlewareBindings() method", () => {
  let appExpress: AppExpress;

  beforeEach(() => {
    appExpress = serveEveryLoadedController(new AppExpress() as AppExpress);
    (appExpress as unknown as { app: express.Application }).app = {
      use: jest.fn(),
    } as unknown as express.Application;
    jest.clearAllMocks();
  });

  const collect = (): unknown =>
    (
      appExpress as unknown as {
        collectMiddlewareBindings: () => unknown;
      }
    ).collectMiddlewareBindings();

  it("returns undefined when no controllers are registered", () => {
    (getControllersFromMetadata as jest.Mock).mockReturnValue([]);
    expect(collect()).toBeUndefined();
  });

  it("harvests controller- and route-scoped middleware bindings", () => {
    class UserController {
      create() {}
    }

    (getControllersFromMetadata as jest.Mock).mockReturnValue([UserController]);
    (getControllerMetadata as jest.Mock).mockReturnValue({
      path: "/users",
      middleware: [AuthMiddleware, "NamedMiddleware"],
    });
    (getControllerMethodMetadata as jest.Mock).mockReturnValue([
      {
        key: "create",
        method: "post",
        path: "/:id",
        middleware: ["RouteGuard"],
      },
    ]);

    expect(collect()).toEqual([
      {
        middlewareName: "AuthMiddleware",
        scope: "controller",
        controllerName: "UserController",
      },
      {
        middlewareName: "NamedMiddleware",
        scope: "controller",
        controllerName: "UserController",
      },
      {
        middlewareName: "RouteGuard",
        scope: "route",
        controllerName: "UserController",
        controllerMethod: "create",
        httpMethod: "POST",
        routePath: "/users/:id",
      },
    ]);
  });

  it.each(["8", "9"])("names helmet %s, which gives no name from 9 on", (major) => {
    class UserController {}
    (getControllersFromMetadata as jest.Mock).mockReturnValue([UserController]);
    (getControllerMethodMetadata as jest.Mock).mockReturnValue([]);
    (getControllerMetadata as jest.Mock).mockReturnValue({
      path: "/users",
      middleware: [jest.requireActual(`helmet-${major}`)()],
    });

    const folder = mkdtempSync(join(tmpdir(), "bindings-"));
    const installed = join(__dirname, "../../../node_modules", `helmet-${major}`);
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(installed, join(folder, "node_modules/helmet"), "junction");
    const cwd = jest.spyOn(process, "cwd").mockReturnValue(folder);
    try {
      expect(collect()).toMatchObject([{ middlewareName: "helmetMiddleware" }]);
    } finally {
      cwd.mockRestore();
      rmSync(folder, { recursive: true });
    }
  });
});
