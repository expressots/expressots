// The paths of routes on a live Express application.
//
// Real routers come from the installed Express. Up to `router` 2.2.0 a layer
// tells its mount path only after a request matched it; from 2.3.0 it has
// `rawPath`. The tests with real routers hold for both, or say for which one
// they are.

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express, { type Express, type RequestHandler } from "express";
import { afterEach, describe, expect, it } from "vitest";
import { StudioAgent } from "../agent.js";
import { RouteScanner } from "./route-scanner.js";

type ScannedApp = Parameters<typeof RouteScanner.scanExpressApp>[0];

const ok: RequestHandler = (_req, res) => void res.send("ok");

const probe = express().use("/probe", express.Router());
const TELLS_PATH =
  (probe.router as unknown as { stack: Array<{ rawPath?: unknown }> }).stack[0]
    .rawPath !== undefined;

const pathsOf = (app: unknown): string[] =>
  RouteScanner.scanExpressApp(app as ScannedApp).map((r) => r.path);

function routerWith(...paths: string[]): express.Router {
  const router = express.Router();
  for (const path of paths) router.get(path, ok);
  return router;
}

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** Answers one request, after which `router` 2.2.0 knows what it matched. */
async function request(app: Express, path: string): Promise<void> {
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const answer = await fetch(`http://127.0.0.1:${port}${path}`);
  expect(await answer.text()).toBe("ok");
}

/** The paths that an agent of this application shows. */
async function shownPaths(
  app: unknown,
  globalPrefix?: string,
  staticPaths: string[] = [],
): Promise<string[]> {
  const agent = new StudioAgent({
    expressApp: app,
    globalPrefix,
    port: 0,
    enableRecording: false,
  });
  const { scanner } = agent as unknown as { scanner: RouteScanner };
  scanner.scan = async () => ({
    controllers: [],
    services: [],
    providers: [],
    middleware: [],
    dependencies: [],
    modules: [],
  });
  scanner.getRoutes = () =>
    staticPaths.map((path) => ({
      path,
      method: "GET",
      controller: "AppController",
      controllerMethod: "handler",
    }));
  await agent.scanRoutes();
  return agent.getRoutes().map((r) => r.path);
}

describe("scanExpressApp with real routers", () => {
  it("adds nothing for a router at the root", () => {
    const app = express();
    app.use(routerWith("/a"));
    app.use("/", routerWith("/b"));
    expect(pathsOf(app)).toEqual(["/a", "/b"]);
  });

  it("has the mount path once a request matched", async () => {
    const app = express();
    app.use("/shops/", routerWith("/list"));
    await request(app, "/shops/list");
    expect(pathsOf(app)).toEqual(["/shops/list"]);
  });

  it("has the paths of nested routers once a request matched", async () => {
    const app = express();
    app.use("/shops", express.Router().use("/open", routerWith("/list")));
    await request(app, "/shops/open/list");
    expect(pathsOf(app)).toEqual(["/shops/open/list"]);
  });

  it("does not put the global prefix before a path that is known", async () => {
    const app = express();
    app.get("/ping", ok);
    app.use(routerWith("/root"));
    app.use("/api", routerWith("/users"));
    await request(app, "/api/users");
    expect(await shownPaths(app, "/api", ["/users"])).toEqual([
      "/api/users",
      "/ping",
      "/root",
    ]);
  });

  it("shows a route given a list as one route for each path", () => {
    const app = express();
    app.get(["/a", ["/b", "/a"], /^\/c/], ok);
    app.route(["/d", "/e"]).get(ok).post(ok);
    app.get(/^\/re/, ok);
    app.get([/^\/one/, /^\/two/], ok);
    const routes = RouteScanner.scanExpressApp(app as unknown as ScannedApp);
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /a",
      "GET /b",
      "GET /d",
      "POST /d",
      "GET /e",
      "POST /e",
      "GET /^\\/re/",
      "GET /^\\/one/",
      "GET /^\\/two/",
    ]);
  });

  it("puts the mount path and the global prefix before each path of a list", async () => {
    const router = express.Router();
    router.get(["/a", "/b"], ok);
    const app = express();
    app.get(["/ping", "/health"], ok);
    app.use("/api", router);
    // Before a request, `router` 2.2.0 takes the global prefix for the mount.
    const paths = ["/ping", "/health", "/api/a", "/api/b"];
    expect(await shownPaths(app, "/api")).toEqual(paths);
    await request(app, "/api/b");
    expect(pathsOf(app)).toEqual(paths);
    expect(await shownPaths(app, "/api", ["/a"])).toEqual([
      "/api/a",
      "/ping",
      "/health",
      "/api/b",
    ]);
  });

  it.runIf(TELLS_PATH)(
    "router 2.3.0: combines a mount list with a route's list",
    () => {
      const router = express.Router();
      router.get(["/a", "/b"], ok);
      const app = express();
      app.use(["/v1", "/v2"], router);
      expect(pathsOf(app)).toEqual(["/v1/a", "/v1/b", "/v2/a", "/v2/b"]);
    },
  );

  it.skipIf(TELLS_PATH)(
    "router 2.2.0: takes the global prefix for a path that is not known yet",
    async () => {
      const app = express();
      app.use("/shops", routerWith("/list"));
      expect(pathsOf(app)).toEqual(["/list"]);
      expect(await shownPaths(app)).toEqual(["/list"]);
      expect(await shownPaths(app, "/api")).toEqual(["/api/list"]);
    },
  );

  it.runIf(TELLS_PATH)(
    "router 2.3.0: has the path as written, before any request",
    async () => {
      const app = express();
      app.use("/shops/:id/", routerWith("/items"));
      app.use(["/a", ["/b", /^\/c/]], routerWith("/x"));
      app.use(/^\/re/, routerWith("/y"));
      const paths = ["/shops/:id/items", "/a/x", "/b/x", "/y"];
      expect(pathsOf(app)).toEqual(paths);
      expect(await shownPaths(app, "/api")).toEqual(paths);
      await request(app, "/shops/7/items");
      expect(pathsOf(app)).toEqual(paths);
    },
  );
});

/** A router's layer as `lib/layer.js` of `router` 2.3.0 builds it. */
function mountLayer(path: unknown, stack: unknown[]) {
  return {
    handle: Object.assign(() => {}, { stack }),
    name: "router",
    rawPath: Array.isArray(path) ? path.flat(Infinity) : path,
    slash: path === "/",
    matchers: [() => false],
    route: undefined,
  };
}

/** A route's layer, as `Router.prototype.route` of 2.3.0 builds it. */
function routeLayer(path: unknown) {
  return {
    handle: () => {},
    name: "handle",
    rawPath: Array.isArray(path) ? path.flat(Infinity) : path,
    slash: false,
    matchers: [() => false],
    route: { path, stack: [], methods: { get: true } },
  };
}

const appOf = (...stack: unknown[]) => ({ router: { stack } });

describe("scanExpressApp with the layers of router 2.3.0", () => {
  it.each<[string, unknown, string[]]>([
    ["a path", "/shops", ["/shops/x"]],
    ["a pattern", "/shops/:id", ["/shops/:id/x"]],
    ["the root", "/", ["/x"]],
    ["a trailing slash", "/shops/", ["/shops/x"]],
    ["a list", ["/a", ["/b/", "/"]], ["/a/x", "/b/x", "/x"]],
    ["a list that repeats itself", ["/a", "/a/"], ["/a/x"]],
    ["a RegExp", /^\/re/, ["/x"]],
    ["a RegExp in a list", [/^\/re/, "/a"], ["/a/x"]],
  ])("mounted at %s", (_name, path, expected) => {
    expect(pathsOf(appOf(mountLayer(path, [routeLayer("/x")])))).toEqual(
      expected,
    );
  });

  it("combines a mount list with a route's list", () => {
    const route = routeLayer(["/a", ["/b"]]);
    expect(pathsOf(appOf(mountLayer(["/v1", "/v2"], [route])))).toEqual([
      "/v1/a",
      "/v1/b",
      "/v2/a",
      "/v2/b",
    ]);
  });

  // Express 5 refuses these paths, so no real router can have them.
  it("skips the catch-all paths of a list one by one", () => {
    const app = appOf(routeLayer(["*", "/a", "/*"]), routeLayer(["*", "/*"]));
    expect(pathsOf(app)).toEqual(["/a"]);
  });

  it("combines the paths of nested routers", () => {
    const inner = mountLayer(["/a", "/b"], [routeLayer("/x")]);
    expect(pathsOf(appOf(mountLayer(["/v1", "/v2"], [inner])))).toEqual([
      "/v1/a/x",
      "/v1/b/x",
      "/v2/a/x",
      "/v2/b/x",
    ]);
  });

  it("shows each route once, under the global prefix only if it is there", async () => {
    const app = appOf(
      routeLayer("/ping"),
      mountLayer("/shops", [routeLayer("/x")]),
      mountLayer("/api", [
        routeLayer("/"),
        routeLayer("/users"),
        routeLayer("/late"),
      ]),
    );
    expect(await shownPaths(app, "/api", ["/", "/users"])).toEqual([
      "/api/",
      "/api/users",
      "/ping",
      "/shops/x",
      "/api/late",
    ]);
  });
});

describe("scanExpressApp with the layers of Express 4", () => {
  it("reads the mount path from the RegExp", () => {
    const mounted = (regexp: RegExp) => ({
      name: "router",
      path: undefined,
      regexp,
      handle: {
        stack: [{ route: { path: ["/x", "/y"], methods: { get: true } } }],
      },
    });
    const app = {
      _router: {
        stack: [mounted(/^\/shops\/?(?=\/|$)/i), mounted(/^\/?(?=\/|$)/i)],
      },
    };
    expect(pathsOf(app)).toEqual(["/shops/x", "/shops/y", "/x", "/y"]);
  });
});
