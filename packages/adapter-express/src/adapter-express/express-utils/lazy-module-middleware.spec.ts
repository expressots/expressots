// A lazy module that cannot be loaded: a fixed sentence for the caller, the
// cause in the log.

import "reflect-metadata";
import { CreateLazyModule, LazyModuleLoader, Logger } from "@expressots/core";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createLazyModuleMiddleware } from "./lazy-module-middleware";

const CAUSE = "Cannot find module '/srv/app/dist/admin/secrets.js'";

describe("a lazy module that cannot be loaded", () => {
  let server: Server;
  let logged: jest.SpyInstance;
  const onLoadError = jest.fn();

  beforeAll(async () => {
    const loader = new LazyModuleLoader();
    const lazy = CreateLazyModule([], { name: "AdminModule" });
    jest.spyOn(lazy, "load").mockRejectedValue(new Error(CAUSE));
    loader.register(lazy);

    const app = express();
    app.use(
      createLazyModuleMiddleware({
        routes: [{ prefix: "/admin", moduleName: "AdminModule", loaded: false }],
        loader,
        onLoadError,
      }),
    );
    await new Promise<void>((done) => (server = app.listen(0, () => done())));
  });
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());
  afterAll(() => new Promise((done) => server.close(done)));

  it("answers a fixed sentence and logs the cause", async () => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/admin/users?token=t0ken`);

    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({
      error: "Module Load Failed",
      message: "Failed to load module for route '/admin/users'.",
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "GET /admin/users: failed to load module 'AdminModule'",
      "lazy-loading",
      expect.objectContaining({ message: CAUSE, stack: expect.stringContaining(CAUSE) }),
    );
    expect(onLoadError).toHaveBeenCalledWith("AdminModule", expect.any(Error));
  });
});

describe("the module of a path", () => {
  it.each([
    [undefined, "/admin", ["/admin", "/Admin/users"], ["/adm", "/"]],
    ["/", "/admin", ["/admin", "/admin/"], ["/users"]],
    ["/api/", "admin", ["/api/admin", "/api/admin/users"], ["/api/users", "/admin"]],
    // The prefix guessed for UserModule, and the usual path of its controller.
    [undefined, "/user", ["/user", "/users", "/users/1"], ["/use"]],
    ["/api", "/user", ["/api/users/1"], ["/users/1"]],
    ["/api", "/", ["/api", "/api/users"], ["/apiary", "/"]],
  ])("with the prefix %s and %s", async (globalPrefix, prefix, loads, passes) => {
    const loader = new LazyModuleLoader();
    const isLoaded = jest.spyOn(loader, "isLoaded").mockReturnValue(true);
    const route = { prefix, moduleName: "AdminModule", loaded: false };
    const middleware = createLazyModuleMiddleware({
      routes: [route],
      loader,
      globalPrefix,
    });
    const asked = async (path: string): Promise<boolean> => {
      isLoaded.mockClear();
      await middleware({ path } as express.Request, {} as express.Response, () => {});
      return isLoaded.mock.calls.length > 0;
    };

    for (const path of passes) expect([path, await asked(path)]).toEqual([path, false]);
    for (const path of loads) {
      route.loaded = false;
      expect([path, await asked(path)]).toEqual([path, true]);
    }
  });
});
