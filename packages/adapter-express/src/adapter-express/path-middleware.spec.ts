// `this.Middleware.add({ path, middlewares })` over HTTP: for which requests
// the middleware runs, with every way of writing the global prefix and the
// path, and what the start says about a path that fits no route.

import "reflect-metadata";
import { request } from "node:http";
import {
  createTestApp,
  CreateModule,
  ExpressoMiddleware,
  FrameworkError,
  Logger,
  type AppContainer,
  type TestAppResult,
} from "@expressots/core";
import express, { type NextFunction, type Request, type Response } from "express";
import { AppExpress } from "./application-express";
import { BaseMiddleware } from "./express-utils/base-middleware";
import { controller, Get, Http, Post, Version } from "./express-utils/decorators";

@controller("/")
class HomeController {
  @Get("/")
  home() {
    return "home";
  }
}

@controller("/admin")
class AdminController {
  @Get("/")
  list() {
    return "list";
  }
  @Post("/")
  add() {
    return "add";
  }
  @Get("/reports/:id")
  report() {
    return "report";
  }
}

@controller("/administrator")
class AdministratorController {
  @Get("/")
  one() {
    return "one";
  }
}

@controller("/users")
class UsersController {
  @Get("/")
  list() {
    return "list";
  }
  @Get("/:id")
  @Http(202)
  one() {
    return "one";
  }
}

@controller("/files")
class FilesController {
  @Get("/*path")
  file() {
    return "file";
  }
}

@Version("v1")
@controller("/orders")
class OrdersController {
  @Get("/")
  list() {
    return "list";
  }
}

const ran = (response: Response, kind: string): void => {
  response.append("x-ran", kind);
};

class WithHandler extends BaseMiddleware {
  handler(_request: Request, response: Response, next: NextFunction): void {
    ran(response, this.kind);
    next();
  }
  private readonly kind = "handler";
}

class WithUse extends ExpressoMiddleware {
  use(_request: Request, response: Response, next: NextFunction): void {
    ran(response, this.kind);
    next();
  }
  private readonly kind = "use";
}

function plain(_request: Request, response: Response, next: NextFunction): void {
  ran(response, "function");
  next();
}

type Entry = Parameters<AppExpress["Middleware"]["add"]>[0];

interface Setup {
  prefix?: string;
  entries: Array<Entry>;
  configure?: (app: AppExpress) => void;
}

const appWith = ({ prefix, entries, configure }: Setup) =>
  class extends AppExpress {
    readonly modules: AppContainer = this.configContainer(
      [
        CreateModule([
          HomeController,
          AdminController,
          AdministratorController,
          UsersController,
          FilesController,
          OrdersController,
        ]),
      ],
      { controllers: "listed" },
    );

    globalConfiguration(): void {
      if (prefix !== undefined) this.setGlobalRoutePrefix(prefix);
    }

    async configureServices(): Promise<void> {
      configure?.(this);
      for (const entry of entries) this.Middleware.add(entry);
    }
  };

let app: TestAppResult | undefined;
let warned: jest.SpyInstance;

const start = async (setup: Setup): Promise<void> => {
  app = await createTestApp(appWith(setup), { autoCleanup: false });
};

/** The path goes out as it is written, which `fetch` does not promise. */
const call = (path: string, method = "GET") =>
  new Promise<{ status?: number; ran: string }>((resolve, reject) => {
    const { hostname, port } = new URL(app!.baseUrl);
    request({ hostname, port, method, path, agent: false }, (response) => {
      response.resume().once("end", () =>
        resolve({
          status: response.statusCode,
          ran: String(response.headers["x-ran"] ?? ""),
        }),
      );
    })
      .once("error", reject)
      .end();
  });

const unusedPaths = (): Array<string> =>
  warned.mock.calls.map(([text]) => String(text)).filter((text) => text.includes("EXP4014"));

beforeEach(() => {
  warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  warned.mockRestore();
  await app?.cleanup();
  app = undefined;
});

/** Each kind once, in the order they were given. */
const ONCE = "function, handler, use";

/** Requests below the prefix: `[path, method]`. */
type Requests = Array<[path: string, method?: string]>;

const admin = {
  run: [
    ["/admin"],
    ["/admin", "POST"],
    ["/admin/"],
    ["/ADMIN"],
    ["/admin?page=1"],
    ["/admin/reports/1"],
  ] as Requests,
  not: [["/administrator"], ["/users/1"], ["/"]] as Requests,
};
const everything = {
  run: [["/"], ["/admin"], ["/administrator"], ["/users/1"], ["/files/a/b"]] as Requests,
  not: [] as Requests,
};

const paths: Array<[string, { run: Requests; not: Requests }]> = [
  ["/admin", admin],
  ["admin", admin],
  ["/admin/", admin],
  ["admin/", admin],
  ["//admin", admin],
  ["/", everything],
  ["", everything],
  ["/users/:id", { run: [["/users/1"], ["/Users/1/"]], not: [["/users"], ["/admin"]] }],
  ["/files/*rest", { run: [["/files/a"], ["/files/a/b"]], not: [["/users/1"]] }],
  ["/users{/:id}", { run: [["/users"], ["/users/1"]], not: [["/admin"]] }],
];

describe.each([
  ["no prefix", undefined, ""],
  ["the prefix /", "/", ""],
  ["the prefix /api", "/api", "/api"],
  ["the prefix /api/", "/api/", "/api"],
  ["the prefix api", "api", "/api"],
])("with %s, the middleware of a path", (_, prefix, base) => {
  const written: typeof paths = base
    ? [
        ...paths,
        ["/api/admin", admin],
        ["api/admin/", admin],
        ["/API/admin", admin],
        ["/api", everything],
        ["/api/", everything],
        ["/api/users/:id", { run: [["/users/1"]], not: [["/users"], ["/admin"]] }],
      ]
    : paths;

  it.each(written)("%s runs once for its requests, of each kind", async (path, { run, not }) => {
    await start({
      prefix,
      entries: [
        { path, middlewares: [plain, new WithHandler(), new WithUse()] } as unknown as Entry,
      ],
    });

    for (const [at, method] of run) {
      const answer = await call(base + at, method);
      expect([at, method, answer.ran]).toEqual([at, method, ONCE]);
      expect(answer.status).toBeLessThan(300);
    }
    for (const [at, method] of not) {
      expect([at, (await call(base + at, method)).ran]).toEqual([at, ""]);
    }
    expect(unusedPaths()).toEqual([]);
  });

  it("applies the status of @Http() to its route", async () => {
    await start({ prefix, entries: [] });
    expect((await call(`${base}/users/1`)).status).toBe(202);
  });
});

describe("a path that begins with the prefix", () => {
  it("still runs where it ran before, below the prefix", async () => {
    const seen: Array<string> = [];
    const at = (request: Request, _response: Response, next: NextFunction): void => {
      seen.push(request.baseUrl);
      next();
    };
    await start({ prefix: "/admin", entries: [{ path: "/admin", middlewares: [at] }] });

    await call("/admin/admin/reports/1");
    await call("/admin/users");
    expect(seen).toEqual(["/admin/admin", "/admin"]);
  });

  it("is told by whole segments", async () => {
    await start({ prefix: "/admin", entries: [{ path: "/administrator", middlewares: [plain] }] });
    expect((await call("/admin/administrator")).ran).toBe("function");
    expect((await call("/administrator")).ran).toBe("");
  });
});

describe("a path that begins with a pattern", () => {
  it.each<[string, Requests]>([
    ["{*rest}", [["/api"], ["/api/"], ["/api/admin"], ["/api/users/1"]]],
    ["*rest", [["/api/"], ["/api/admin"], ["/api/users/1"]]],
  ])("%s runs once for all below the prefix", async (path, run) => {
    await start({ prefix: "/api", entries: [{ path, middlewares: [plain] }] });
    for (const [at] of run) expect([at, (await call(at)).ran]).toEqual([at, "function"]);
    expect(unusedPaths()).toEqual([]);
  });

  it.each<[string, Requests]>([
    ["{*rest}", [["/acme/"], ["/acme/admin"], ["/acme/users/1"]]],
    ["*rest", [["/acme/admin"], ["/acme/users/1"]]],
    [":name", [["/acme/admin"], ["/acme/users/1"]]],
  ])("%s runs once below the prefix /:tenant/", async (path, run) => {
    await start({ prefix: "/:tenant/", entries: [{ path, middlewares: [plain] }] });
    for (const [at] of run) expect([at, (await call(at)).ran]).toEqual([at, "function"]);
    expect(unusedPaths()).toEqual([]);
  });

  it("stops the start when Express cannot read it by itself", async () => {
    const error = await start({
      prefix: "/:tenant",
      entries: [{ path: "*", middlewares: [plain] }],
    }).catch((e) => e);
    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.message).toContain('Express cannot read the path "*"');
  });

  it(":name runs for one segment below the prefix", async () => {
    await start({ prefix: "/api", entries: [{ path: ":name", middlewares: [plain] }] });
    expect((await call("/api/admin")).ran).toBe("function");
    expect((await call("/api")).ran).toBe("");
  });
});

describe("a path that is not a text", () => {
  const entry = (path: unknown): Entry => ({ path, middlewares: [plain] }) as unknown as Entry;

  it("runs once for each path of a list, below the prefix", async () => {
    await start({ prefix: "/api", entries: [entry(["/admin", "/users", "/api/admin"])] });
    expect((await call("/api/admin")).ran).toBe("function");
    expect((await call("/api/users/1")).ran).toBe("function");
    expect((await call("/api/administrator")).ran).toBe("");
  });

  it("runs for a RegExp as Express reads it", async () => {
    await start({ prefix: "/api", entries: [entry(/^\/api\/(admin|users)$/)] });
    expect((await call("/api/admin")).ran).toBe("function");
    expect((await call("/api/administrator")).ran).toBe("");
  });

  it("is not judged at the start", async () => {
    await start({ entries: [entry(["/nowhere-1", "/nowhere-2"]), entry(/^\/nowhere-3/)] });
    expect(unusedPaths()).toEqual([]);
  });
});

it("an entry without a path runs for every request", async () => {
  await start({ prefix: "/api", entries: [{ middlewares: [plain] } as Entry] });
  expect((await call("/api/users")).ran).toBe("function");
});

it("an error of an async handler() is answered", async () => {
  class Rejects extends BaseMiddleware {
    async handler(): Promise<void> {
      throw new Error("no");
    }
  }
  await start({ entries: [{ path: "/users", middlewares: [new Rejects()] } as unknown as Entry] });
  expect((await call("/users")).status).toBe(500);
});

describe("a path Express cannot read", () => {
  it.each(["/files/*", "/users/:id(\\d+)", "/users/:id?"])("%s stops the start", async (path) => {
    const error = await start({ entries: [{ path, middlewares: [plain] }] }).catch((e) => e);
    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.code).toBe("EXP4014");
    expect(error.message).toContain(`Express cannot read the path "${path}"`);
    expect(error.message).toContain(
      `Requested by: this.Middleware.add({ path: "${path}", middlewares: [plain] })`,
    );
  });
});

// A warning is logged once per process for its path: each test has its own.
describe("the start warning EXP4014", () => {
  it("names the path, where it is, the nearest route and the fix", async () => {
    await start({ prefix: "/api", entries: [{ path: "/admni", middlewares: [plain] }] });
    expect(unusedPaths()).toEqual([
      [
        'The middleware for path "/admni" fits no route of the application.',
        "  Why: it is mounted at /api/admni, and no route is there or below. The nearest is /api/admin.",
        '  Fix: write path: "/admin" in this.Middleware.add(). The prefix /api is put before it. A middleware that answers this path itself is fine: give it as express.Router().use(middleware), and this message ends.',
        "  Code: EXP4014",
      ].join("\n"),
    ]);
  });

  it.each([
    // With a slash at the end: middleware-added-twice.spec.ts names "/orders", and
    // both files can run in one Jest worker, which is one process.
    [undefined, "/orders/", 'write path: "/v1/orders" in'],
    ["/api", "/api/amdin", 'write path: "/admin" in'],
    [undefined, "/api/users/list", "The nearest is /users"],
    [undefined, "/users/1/posts", 'write path: "/users/:id" in'],
    [
      undefined,
      "/something-else-entirely",
      "the path of a route in this.Middleware.add(), such as",
    ],
  ])("with the prefix %s and the path %s says: %s", async (prefix, path, text) => {
    await start({ prefix, entries: [{ path, middlewares: [plain] }] });
    expect(unusedPaths()).toHaveLength(1);
    expect(unusedPaths()[0]).toContain(text);
  });

  it("is there beside the middleware of a preset", async () => {
    await start({
      entries: [{ path: "/none-beside-preset", middlewares: [plain] }],
      configure: ({ Middleware }) =>
        Middleware.applyPreset("api", {
          security: { cors: false, headers: false, rateLimit: false },
        }),
    });
    expect(unusedPaths()).toHaveLength(1);
  });

  it.each<[string, unknown, string, express.RequestHandler]>([
    [
      "a function",
      plain,
      "express.Router().use(middleware)",
      express.Router().use(plain) as express.RequestHandler,
    ],
    [
      "a class with use()",
      new WithUse(),
      "express.Router().use(middleware.use.bind(middleware))",
      ((middleware) => express.Router().use(middleware.use.bind(middleware)))(new WithUse()),
    ],
    [
      "a class with handler()",
      new WithHandler(),
      "express.Router().use(middleware.handler.bind(middleware))",
      ((middleware) => express.Router().use(middleware.handler.bind(middleware)))(
        new WithHandler(),
      ),
    ],
  ])("ends for %s given as the fix says", async (kind, middleware, text, wrapped) => {
    const path = `/answered-by-${kind.replace(/\W+/g, "-")}`;
    await start({ entries: [{ path, middlewares: [middleware] } as Entry] });
    expect(unusedPaths()).toHaveLength(1);
    expect(unusedPaths()[0]).toContain(`is fine: give it as ${text}, and this message ends.`);
    await app!.cleanup();

    // Another path: each is named once in a process.
    warned.mockClear();
    await start({ entries: [{ path: `${path}-2`, middlewares: [wrapped] }] });
    expect(unusedPaths()).toEqual([]);
    expect((await call(`${path}-2`)).ran).not.toBe("");
  });

  it("never stops the start when the check itself fails", async () => {
    let thrown = 0;
    warned.mockImplementation((text: string) => {
      if (!String(text).includes("EXP4014")) return;
      thrown++;
      throw new Error("no");
    });
    await start({ entries: [{ path: "/check-throws", middlewares: [plain] }] });
    expect(thrown).toBe(1);
    expect((await call("/admin")).status).toBe(200);
  });

  const router = express.Router().get("/legacy/list", (_request, response) => {
    response.send("list");
  });
  const answers = (_request: Request, response: Response): void => {
    response.send("ok");
  };
  class Answers extends ExpressoMiddleware {
    use(_request: Request, response: Response): void {
      response.send("ok");
    }
  }

  it.each<[string, Setup]>([
    ["a router at the path", { entries: [{ path: "/quiet-1", middlewares: [plain, router] }] }],
    ["a function that answers", { entries: [{ path: "/quiet-2", middlewares: [answers] }] }],
    ["a class that answers", { entries: [{ path: "/quiet-3", middlewares: [new Answers()] }] }],
    [
      "a path that another entry answers",
      {
        entries: [
          { path: "/quiet-5", middlewares: [router] },
          { path: "/quiet-5/legacy", middlewares: [plain] },
        ],
      },
    ],
    ["a router for all", { entries: [{ path: "/quiet-6", middlewares: [plain] }, router] }],
    [
      "static files",
      {
        entries: [{ path: "/quiet-7", middlewares: [plain] }],
        configure: ({ Middleware }) => Middleware.static({ path: __dirname }),
      },
    ],
    [
      "static files at a prefix",
      { entries: [{ path: "/quiet-8", middlewares: [express.static(__dirname)] }] },
    ],
    [
      "a conditional middleware",
      {
        entries: [{ path: "/quiet-9", middlewares: [plain] }],
        configure: ({ Middleware }) =>
          Middleware.addConditional({ condition: () => true, middleware: plain }),
      },
    ],
    ["an application", { entries: [{ path: "/quiet-10", middlewares: [express()] }] }],
    ["a path broader than a route", { entries: [{ path: "/v1", middlewares: [plain] }] }],
    ["a wildcard", { entries: [{ path: "/*rest", middlewares: [plain] }] }],
  ])("is not there for %s", async (_, setup) => {
    await start(setup);
    expect(unusedPaths()).toEqual([]);
  });
});
