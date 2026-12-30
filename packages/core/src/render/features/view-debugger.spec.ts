/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request, Response } from "express";
import { ViewDebugger } from "./view-debugger";
import type { IRenderService } from "../render-interface.js";
import { Logger } from "../../provider/logger/logger.provider.js";

// By its file: core's jest.config.ts maps "express" itself to a mock.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require("express/lib/express") as typeof import("express");

const FAILED =
  "The view debugger could not answer. The application's log says why.";

function createMockRenderService(): jest.Mocked<
  Pick<
    IRenderService,
    | "render"
    | "getRegisteredEngines"
    | "getActiveEngine"
    | "getViewFiles"
    | "getConfig"
    | "getMetrics"
  >
> {
  return {
    render: jest.fn().mockResolvedValue("<p>rendered</p>"),
    getRegisteredEngines: jest.fn().mockReturnValue(["ejs"]),
    getActiveEngine: jest.fn().mockReturnValue({ name: "ejs<script>" }),
    getViewFiles: jest.fn().mockReturnValue([]),
    getConfig: jest.fn().mockReturnValue({}),
    getMetrics: jest.fn().mockReturnValue({}),
  } as any;
}

function createMockResponse(): Response {
  return {
    json: jest.fn(),
    send: jest.fn(),
    setHeader: jest.fn(),
    status: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
  } as any;
}

describe("ViewDebugger", () => {
  it("escapes HTML in preview wrapper for view and engine names", async () => {
    const renderService = createMockRenderService();
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const req = {
      params: { view: '<img src=x onerror="alert(1)">' },
      query: {},
    } as unknown as Request;
    const res = createMockResponse();

    await (debuggerInstance as any).handlePreviewEndpoint(req, res);

    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "text/html");
    const html = (res.send as jest.Mock).mock.calls[0][0] as string;
    expect(html).not.toContain('onerror="alert(1)"');
    expect(html).toContain("&lt;img");
    expect(html).toContain("ejs&lt;script&gt;");
    expect(html).toContain("<p>rendered</p>");
  });

  it("joins Express 5 array view params before rendering", async () => {
    const renderService = createMockRenderService();
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const req = {
      params: { view: ["users", "profile"] },
      query: {},
    } as unknown as Request;
    const res = createMockResponse();

    await (debuggerInstance as any).handlePreviewEndpoint(req, res);

    expect(renderService.render).toHaveBeenCalledWith(
      "users/profile",
      expect.any(Object),
    );
  });

  it("returns JSON error payload when preview rendering fails", async () => {
    const renderService = createMockRenderService();
    renderService.render.mockRejectedValue(new Error("render failed"));
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const req = {
      params: { view: "broken" },
      query: {},
    } as unknown as Request;
    const res = createMockResponse();

    await (debuggerInstance as any).handlePreviewEndpoint(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: FAILED,
      view: "broken",
    });
  });

  it("registers debug routes once and serves list, info, and metrics endpoints", () => {
    const renderService = createMockRenderService();
    renderService.getViewFiles.mockReturnValue(["users/profile.ejs"]);
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const handlers: Record<string, (req: Request, res: Response) => void> = {};
    const app = {
      get: jest.fn(
        (route: string, handler: (req: Request, res: Response) => void) => {
          handlers[route] = handler;
        },
      ),
    };

    debuggerInstance.registerRoutes(app as any);
    debuggerInstance.registerRoutes(app as any);

    expect(app.get).toHaveBeenCalledTimes(4);

    const listRes = createMockResponse();
    handlers["/__views"]({ params: {}, query: {} } as Request, listRes);
    expect(listRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        engines: ["ejs"],
        views: ["users/profile.ejs"],
      }),
    );

    const infoRes = createMockResponse();
    handlers["/__views/info/*view"](
      { params: { view: "users/profile" }, query: {} } as unknown as Request,
      infoRes,
    );
    expect(infoRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        view: "users/profile",
        files: ["users/profile.ejs"],
      }),
    );

    const metricsRes = createMockResponse();
    handlers["/__views/metrics"](
      { params: {}, query: {} } as Request,
      metricsRes,
    );
    expect(metricsRes.json).toHaveBeenCalledWith(renderService.getMetrics());
  });

  it("routes preview requests through the registered handler", async () => {
    const renderService = createMockRenderService();
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const handlers: Record<string, (req: Request, res: Response) => void> = {};
    const app = {
      get: jest.fn(
        (route: string, handler: (req: Request, res: Response) => void) => {
          handlers[route] = handler;
        },
      ),
    };

    debuggerInstance.registerRoutes(app as any);

    const res = createMockResponse();
    await handlers["/__views/preview/*view"](
      { params: { view: "dashboard" }, query: {} } as unknown as Request,
      res,
    );

    expect(renderService.render).toHaveBeenCalledWith("dashboard", {});
    expect(res.send).toHaveBeenCalled();
  });

  it("returns JSON errors when list, info, or metrics handlers fail", () => {
    const renderService = createMockRenderService();
    renderService.getRegisteredEngines.mockImplementation(() => {
      throw new Error("list failed");
    });
    renderService.getViewFiles.mockImplementation(() => {
      throw new Error("info failed");
    });
    renderService.getMetrics.mockImplementation(() => {
      throw new Error("metrics failed");
    });

    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const handlers: Record<string, (req: Request, res: Response) => void> = {};
    const app = {
      get: jest.fn(
        (route: string, handler: (req: Request, res: Response) => void) => {
          handlers[route] = handler;
        },
      ),
    };

    debuggerInstance.registerRoutes(app as any);

    const listRes = createMockResponse();
    handlers["/__views"]({ params: {}, query: {} } as Request, listRes);
    expect(listRes.status).toHaveBeenCalledWith(500);
    expect(listRes.json).toHaveBeenCalledWith({ error: FAILED });

    renderService.getRegisteredEngines.mockReturnValue(["ejs"]);
    const infoRes = createMockResponse();
    handlers["/__views/info/*view"](
      { params: { view: "missing" }, query: {} } as unknown as Request,
      infoRes,
    );
    expect(infoRes.status).toHaveBeenCalledWith(500);
    expect(infoRes.json).toHaveBeenCalledWith({ error: FAILED });

    renderService.getViewFiles.mockReturnValue([]);
    const metricsRes = createMockResponse();
    handlers["/__views/metrics"](
      { params: {}, query: {} } as Request,
      metricsRes,
    );
    expect(metricsRes.status).toHaveBeenCalledWith(500);
    expect(metricsRes.json).toHaveBeenCalledWith({ error: FAILED });
  });

  it("escapes all HTML entities in preview wrapper output", async () => {
    const renderService = createMockRenderService();
    renderService.getActiveEngine.mockReturnValue({ name: `a&b<>"'` } as any);
    const debuggerInstance = new ViewDebugger(
      renderService as unknown as IRenderService,
    );
    const req = {
      params: { view: `v&<>"'` },
      query: {},
    } as unknown as Request;
    const res = createMockResponse();

    await (debuggerInstance as any).handlePreviewEndpoint(req, res);

    const html = (res.send as jest.Mock).mock.calls[0][0] as string;
    expect(html).toContain("v&amp;&lt;&gt;&quot;&#39;");
    expect(html).toContain("a&amp;b&lt;&gt;&quot;&#39;");
  });
});

describe("ViewDebugger, the views it previews", () => {
  it.each([
    ["home", true],
    ["users/profile", true],
    ["../shared/footer", true],
    ["../note", false],
    ["users/../../note", false],
  ])("%s: %s", async (view, shown) => {
    const service = createMockRenderService();
    service.getConfig.mockReturnValue({ viewsDir: ["views", "shared"] } as any);
    const handlers: Record<string, any> = {};
    new ViewDebugger(service as unknown as IRenderService).registerRoutes({
      get: (route: string, handler: any) => (handlers[route] = handler),
    } as any);
    const res = createMockResponse();
    await handlers["/__views/preview/*view"](
      { params: { view: view.split("/") }, query: {} },
      res,
    );
    expect(service.render).toHaveBeenCalledTimes(shown ? 1 : 0);
    expect(res.send).toHaveBeenCalledTimes(shown ? 1 : 0);
    if (!shown) expect(res.status).toHaveBeenCalledWith(500);
  });
});

/** A request made on this machine to a local name, unless told otherwise. */
function createMockRequest(
  parts: { headers?: object; address?: string } = {},
): Request {
  return {
    params: { view: ["home"] },
    query: {},
    headers: { host: "localhost:3000", ...parts.headers },
    socket: { remoteAddress: parts.address ?? "127.0.0.1" },
  } as unknown as Request;
}

/** The handlers a debugger registers, by route. */
function handlersOf(
  renderService: object,
  ...askedFor: Array<() => boolean>
): Record<string, (req: Request, res: Response, next: () => void) => void> {
  const handlers: ReturnType<typeof handlersOf> = {};
  new ViewDebugger(renderService as IRenderService).registerRoutes(
    {
      get: (route: string, handler: any) => (handlers[route] = handler),
    } as any,
    ...askedFor,
  );
  return handlers;
}

describe("ViewDebugger that nothing asked for, for whom it answers", () => {
  const notAskedFor = (): boolean => false;
  const routes = [
    "/__views",
    "/__views/preview/*view",
    "/__views/info/*view",
    "/__views/metrics",
  ];

  it.each([
    ["127.0.0.1", "localhost:3000"],
    ["::1", "[::1]:3000"],
    ["::ffff:127.0.0.1", "127.0.0.1"],
    ["127.0.0.1", "app.localhost:3000"],
  ])("answers a request from %s to %s", (address, host) => {
    const res = createMockResponse();
    const next = jest.fn();
    handlersOf(createMockRenderService(), notAskedFor)["/__views"](
      createMockRequest({ address, headers: { host } }),
      res,
      next,
    );
    expect(res.json).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["none", "same-origin"])(
    "answers a browser that says Sec-Fetch-Site: %s",
    (site) => {
      const res = createMockResponse();
      handlersOf(createMockRenderService(), notAskedFor)["/__views"](
        createMockRequest({ headers: { "sec-fetch-site": site } }),
        res,
        jest.fn(),
      );
      expect(res.json).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["another machine", { address: "192.168.1.20" }],
    ["an address that is not known", { address: "" }],
    ["another name", { headers: { host: "app.example.com" } }],
    [
      "a name that begins like a local one",
      { headers: { host: "localhost.example.com" } },
    ],
    ["no name", { headers: { host: undefined } }],
    [
      "a proxy (X-Forwarded-For)",
      { headers: { "x-forwarded-for": "127.0.0.1" } },
    ],
    [
      "a proxy (X-Forwarded-Host)",
      { headers: { "x-forwarded-host": "localhost" } },
    ],
    ["a proxy (Forwarded)", { headers: { forwarded: "for=127.0.0.1" } }],
    ["another website", { headers: { "sec-fetch-site": "cross-site" } }],
    ["another port", { headers: { "sec-fetch-site": "same-site" } }],
  ])("passes on a request from %s, on every route", (_from, parts) => {
    const handlers = handlersOf(createMockRenderService(), notAskedFor);
    for (const route of routes) {
      const res = createMockResponse();
      const next = jest.fn();
      handlers[route](createMockRequest(parts), res, next);
      expect(next).toHaveBeenCalledWith();
      expect(res.json).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    }
  });
});

describe("ViewDebugger that was asked for", () => {
  const elsewhere = {
    address: "192.168.1.20",
    headers: { host: "app.example.com", "x-forwarded-for": "10.0.0.1" },
  };

  it("answers every caller, also when the application registers it itself", async () => {
    for (const askedFor of [[], [() => true]]) {
      const handlers = handlersOf(createMockRenderService(), ...askedFor);
      expect(Object.keys(handlers)).toHaveLength(4);
      for (const handler of Object.values(handlers)) {
        const res = createMockResponse();
        const next = jest.fn();
        await handler(createMockRequest(elsewhere), res, next);
        expect(next).not.toHaveBeenCalled();
        expect(
          jest.mocked(res.json).mock.calls.length +
            jest.mocked(res.send).mock.calls.length,
        ).toBe(1);
      }
    }
  });

  it("answers every caller from the moment it is asked for", () => {
    let asked = false;
    const handler = handlersOf(createMockRenderService(), () => asked)[
      "/__views"
    ];
    const res = createMockResponse();
    const next = jest.fn();
    handler(createMockRequest(elsewhere), res, next);
    expect(next).toHaveBeenCalledTimes(1);
    asked = true;
    handler(createMockRequest(elsewhere), res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledTimes(1);
  });
});

describe("ViewDebugger, over HTTP, when the render service fails", () => {
  const failure = new Error("ENOENT: /srv/app/views/secret.ejs");
  let server: Server;
  let logged: jest.SpyInstance;

  beforeAll(async () => {
    const fail = (): never => {
      throw failure;
    };
    const app = express();
    new ViewDebugger({
      render: () => Promise.reject(failure),
      getRegisteredEngines: fail,
      getActiveEngine: fail,
      getViewFiles: fail,
      getConfig: fail,
      getMetrics: fail,
    } as unknown as IRenderService).registerRoutes(app);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
  });

  beforeEach(() => {
    logged = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
  });

  afterEach(() => logged.mockRestore());
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it.each([
    ["/__views", "GET /__views", {}],
    [
      "/__views/preview/users/profile",
      "GET /__views/preview/:view",
      { view: "users/profile" },
    ],
    [
      "/__views/preview/users?data=s3cret",
      "GET /__views/preview/:view",
      { view: "users" },
    ],
    ["/__views/info/users", "GET /__views/info/:view", {}],
    ["/__views/metrics", "GET /__views/metrics", {}],
  ])(
    "%s answers a fixed sentence and logs the error with its route",
    async (path, route, members) => {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}${path}`);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: FAILED, ...members });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledWith(
        `${route} failed`,
        "view-debugger",
        path.includes("data=") ? expect.any(SyntaxError) : failure,
      );
    },
  );
});

describe("ViewDebugger, over HTTP, after a middleware that sets text/html", () => {
  let server: Server;

  beforeAll(async () => {
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader("Content-Type", "text/html");
      next();
    });
    new ViewDebugger({
      ...createMockRenderService(),
      render: () => Promise.reject(new Error("render failed")),
    } as unknown as IRenderService).registerRoutes(app);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await new Promise((resolve) => server.close(resolve));
  });

  it.each([
    ["/__views", 200],
    ["/__views/info/users", 200],
    ["/__views/metrics", 200],
    ["/__views/preview/users", 500],
  ])("answers %s with JSON", async (path, status) => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}${path}`);
    expect(answer.status).toBe(status);
    expect(answer.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    await expect(answer.json()).resolves.toBeDefined();
  });
});
