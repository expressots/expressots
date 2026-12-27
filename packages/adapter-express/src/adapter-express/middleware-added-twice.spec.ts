// What runs over HTTP, and how often, when `this.Middleware` is given
// several middleware of one name, one class or one path, or one twice.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  ExpressoMiddleware,
  Logger,
  type Middleware,
  type AppContainer,
  type TestAppResult,
} from "@expressots/core";
import express, { type NextFunction, type Request, type Response } from "express";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { body, controller, Get, Post } from "./express-utils/decorators";

@controller("/users")
class UsersController {
  @Get("/")
  list() {
    return "list";
  }
  @Post("/")
  add(@body() sent: unknown) {
    return { sent };
  }
}

class Tag extends ExpressoMiddleware {
  constructor(private readonly tag: string) {
    super();
  }
  use(_request: Request, response: Response, next: NextFunction): void {
    response.append("x-ran", this.tag);
    next();
  }
}

/** A function with the name `tagged`, whatever it adds. */
const tagged = (tag: string) =>
  function tagged(_request: Request, response: Response, next: NextFunction): void {
    response.append("x-ran", tag);
    next();
  };

const appWith = (configure: (middleware: Middleware) => void, prefix?: string) =>
  class extends AppExpress {
    readonly modules: AppContainer = this.configContainer([CreateModule([UsersController])], {
      controllers: "listed",
    });
    globalConfiguration(): void {
      if (prefix) this.setGlobalRoutePrefix(prefix);
    }
    async configureServices(): Promise<void> {
      configure(this.Middleware as Middleware);
    }
  };

let app: TestAppResult | undefined;
let middleware: Middleware;
let warned: jest.SpyInstance;

const start = async (
  configure: (middleware: Middleware) => void,
  prefix?: string,
): Promise<void> => {
  app = await createTestApp(
    appWith((given) => {
      middleware = given;
      configure(given);
    }, prefix),
    { autoCleanup: false },
  );
};

const ran = async (path = "/users"): Promise<string> =>
  (await fetch(app!.baseUrl + path)).headers.get("x-ran") ?? "";

const post = async (text: string, type = "application/json") => {
  const response = await fetch(`${app!.baseUrl}/users`, {
    method: "POST",
    headers: { "content-type": type },
    body: text,
  });
  return { status: response.status, text: await response.text() };
};

/** The warnings of the middleware service. */
const warnings = (): Array<string> =>
  warned.mock.calls.filter(([, from]) => from === "middleware-service").map(([text]) => text);

const names = (): Array<string> => middleware.getPipelineInfo().entries.map(({ name }) => name);

beforeEach(() => {
  warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  warned.mockRestore();
  await app?.cleanup();
  app = undefined;
});

describe("over HTTP", () => {
  it("two functions of one name both run, in their order", async () => {
    await start((use) => {
      use.add(tagged("one"));
      use.add(tagged("two"));
    });
    expect(await ran()).toBe("one, two");
    expect(names()).toEqual(["tagged", "tagged (2)"]);
    expect(warnings()).toEqual([]);
  });

  it("two instances of one class both run, in their order", async () => {
    await start((use) => {
      use.add(new Tag("one"));
      use.add(new Tag("two"));
      use.add(new Tag("three"));
    });
    expect(await ran()).toBe("one, two, three");
    expect(names()).toEqual(["Tag", "Tag (2)", "Tag (3)"]);
    expect(warnings()).toEqual([]);
  });

  it.each([
    [undefined, "/users"],
    ["/api", "/api/users"],
    ["api/", "/api/users"],
  ])("two entries for one path both run, with the prefix %s", async (prefix, at) => {
    await start((use) => {
      use.add({ path: "/users", middlewares: [tagged("one")] });
      use.add({ path: "/users", middlewares: [new Tag("two"), tagged("three")] });
    }, prefix);
    expect(await ran(at)).toBe("one, two, three");
    expect(names()).toEqual(["/users", "/users (2)"]);
    expect(warnings()).toEqual([]);
  });

  it("one function or instance runs once, however often it is added", async () => {
    const one = tagged("one");
    const two = new Tag("two");
    const unnamed = [tagged("three")].map((fn) => Object.defineProperty(fn, "name", { value: "" }));
    await start((use) => {
      for (const each of [one, two, unnamed[0], one, two, unnamed[0]]) use.add(each);
      use.add({ middlewares: [one] });
    });
    expect(await ran()).toBe("one, two, three");
    expect(warnings()).toEqual([
      "[tagged] already exists. Skipping...",
      "[Tag] already exists. Skipping...",
      "[Anonymous] already exists. Skipping...",
      "[tagged] already exists. Skipping...",
    ]);
  });

  it.each([undefined, "/api"])(
    "each middleware of an entry is judged by itself, with the prefix %s",
    async (prefix) => {
      const known = tagged("known");
      await start((use) => {
        use.add({ path: "/users", middlewares: [known] });
        use.add({ path: "users/", middlewares: [tagged("new"), known, new Tag("other")] });
      }, prefix);
      expect(await ran(`${prefix ?? ""}/users`)).toBe("known, new, other");
      expect(warnings()).toEqual(["[tagged] already exists for the path users/. Skipping..."]);
    },
  );

  it("one function runs for each path it is added for", async () => {
    const one = tagged("one");
    await start((use) => {
      use.add({ path: "/users", middlewares: [one] });
      use.add({ path: "/orders", middlewares: [one] });
    });
    expect(await ran("/users")).toBe("one");
    expect(await ran("/orders")).toBe("one");
    expect(warnings()).toEqual([]);
  });

  it("a middleware of a preset that is added again counts a request once", async () => {
    let counted = 0;
    const limit = (_request: Request, _response: Response, next: NextFunction): void => {
      counted++;
      next();
    };
    await start((use) => {
      const security = { headers: false, cors: false, custom: [limit] } as const;
      use.definePreset("limited", { security: { ...security, custom: [limit] } });
      use.applyPreset("limited");
      use.applyPreset("limited");
      use.security({ ...security, custom: [limit] });
      use.add(limit);
    });
    await ran();
    expect(counted).toBe(1);
  });

  it("a built-in middleware runs beside a function that has its name", async () => {
    await start((use) => {
      use.add(function helmet(_request: Request, response: Response, next: NextFunction) {
        response.append("x-ran", "own");
        next();
      });
      use.add(function jsonParser(_request: Request, response: Response, next: NextFunction) {
        response.append("x-ran", "own");
        next();
      });
      use.parse();
    });
    expect(await ran()).toBe("own, own");
    expect((await post('{"a":1}')).text).toBe('{"sent":{"a":1}}');
    expect(names()).toEqual(["helmet", "jsonParser", "jsonParser (2)", "urlencodedParser"]);
  });

  it("a second parse() with other options is named, with its fix, and adds no parser", async () => {
    await start((use) => {
      use.parse({ json: { limit: "10b" }, urlencoded: false });
      use.parse({ json: { limit: "1mb" }, urlencoded: false });
    });
    expect(middleware.count()).toBe(1);
    expect((await post(JSON.stringify("a".repeat(50)))).text).not.toContain("aaa");
    expect(warnings()).toEqual([
      '[jsonParser] already exists, and the options of this call have no effect. Give all options in one this.Middleware.parse() call, or in the overrides of this.Middleware.applyPreset(), or call this.Middleware.remove("jsonParser") before this one.',
    ]);
  });

  it("the fix for a second parse() names the entry of the first, beside a parser of the application", async () => {
    const own = express.json({ type: "text/x" });
    await start((use) => {
      use.add(own);
      use.parse({ json: { limit: "10b" }, urlencoded: false });
      use.parse({ json: { limit: "1mb" }, urlencoded: false });
      const [, listed] = /remove\("(.+)"\)/.exec(warnings()[0])!;
      expect(listed).toBe("jsonParser (2)");
      expect(use.remove(listed)).toBe(true);
      use.parse({ json: { limit: "1mb" }, urlencoded: false });
    });
    expect(warnings()).toEqual([expect.stringMatching(/^\[jsonParser \(2\)\] already exists/)]);
    expect(middleware.getMiddlewarePipeline()[0].middleware).toBe(own);
    const long = "a".repeat(50);
    expect((await post(JSON.stringify([long]))).text).toContain(long);
    expect((await post('{"x":1}', "text/x")).text).toBe('{"sent":{"x":1}}');
  });

  it("a body is read by one parser, and a further one gets what the first leaves", async () => {
    const read: Array<string> = [];
    const verify = (name: string) => (): void => void read.push(name);
    await start((use) => {
      use.parse({ json: { verify: verify("first") }, urlencoded: false });
      use.add(express.json({ type: ["application/json", "text/x"], verify: verify("second") }));
    });
    expect((await post('{"a":1}')).text).toBe('{"sent":{"a":1}}');
    expect((await post('{"b":1}', "text/x")).text).toBe('{"sent":{"b":1}}');
    expect(read).toEqual(["first", "second"]);
    expect(warnings()).toEqual([
      expect.stringContaining("[jsonParser] already exists, and a body is read once"),
    ]);
  });

  it("a second conditional middleware of one given name is named, with its fix", async () => {
    await start((use) => {
      use.add(tagged("function"));
      use.addConditional({ name: "tagged", condition: () => true, middleware: tagged("one") });
      use.addConditional({ name: "tagged", condition: () => true, middleware: tagged("two") });
    });
    expect(await ran()).toBe("function, one");
    expect(names()).toEqual(["tagged", "tagged (2)"]);
    expect(warnings()).toEqual([
      "[tagged] already exists, and this conditional middleware does not run. Give it a name of its own in this.Middleware.addConditional().",
    ]);
  });
});

describe("upload handlers", () => {
  /** Reads the request as multer's handler does, which has this name. */
  const upload = (field: string) =>
    function multerMiddleware(request: Request, response: Response, next: NextFunction): void {
      if (!request.is("multipart/form-data")) return next();
      if (request.readableEnded) return next(new Error("Unexpected end of form"));
      request.on("end", () => {
        response.append("x-ran", field);
        next();
      });
      request.resume();
    };
  const send = async (path: string) => {
    const form = new FormData();
    form.append("photo", new Blob(["pixels"]), "photo.png");
    const response = await fetch(app!.baseUrl + path, { method: "POST", body: form });
    return [response.status, response.headers.get("x-ran")];
  };
  const reads = (paths: string) =>
    expect.stringMatching(
      new RegExp(
        `The body of a request is read once, and an upload handler before this one reads the uploads to ${paths}\\. Use one, or give each a path of its own`,
      ),
    );

  it.each<[string, string, (use: Middleware) => void]>([
    [
      "two functions",
      "every path",
      (use) => {
        use.add(upload("one"));
        use.add(upload("two"));
      },
    ],
    [
      "two entries for one path",
      "/users",
      (use) => {
        use.add({ path: "/users", middlewares: [upload("one")] });
        use.add({ path: "/users", middlewares: [upload("two")] });
      },
    ],
    [
      "a function and an entry without a path",
      "every path",
      (use) => {
        use.add(upload("one"));
        use.add({ middlewares: [upload("two")] } as never);
      },
    ],
  ])("an upload works with %s: the first reads it", async (_name, paths, configure) => {
    await start(configure);
    expect(await send("/users")).toEqual([201, "one"]);
    expect(middleware.count()).toBe(1);
    expect(warnings()).toEqual([reads(paths)]);
    expect(warnings()[0]).toContain("already exists. Skipping...");
  });

  it.each<[string, string, (use: Middleware) => void]>([
    [
      "two in one entry",
      "/users",
      (use) => use.add({ path: "/users", middlewares: [upload("one"), upload("two")] }),
    ],
    [
      "one for every path, then one for a path",
      "/users",
      (use) => {
        use.add(upload("one"));
        use.add({ path: "/users", middlewares: [upload("two")] });
      },
    ],
    [
      "one for a path, then one for a path below it",
      "/users",
      (use) => {
        use.add({ path: "/", middlewares: [upload("one")] });
        use.add({ path: "/users", middlewares: [upload("two")] });
      },
    ],
    [
      "one path that is written in two ways",
      "users/",
      (use) => {
        use.add({ path: "/users", middlewares: [upload("one")] });
        use.add({ path: "users/", middlewares: [upload("two")] });
      },
    ],
    [
      "entries without a path that have other middleware too",
      "every path",
      (use) => {
        use.add({ middlewares: [upload("one"), tagged("a")] } as never);
        use.add({ middlewares: [upload("two"), tagged("b")] } as never);
        use.add({ middlewares: [upload("three")] } as never);
      },
    ],
  ])(
    "both stay with %s, and a warning names what the first reads",
    async (name, paths, configure) => {
      await start(configure);
      const kept = middleware
        .getMiddlewarePipeline()
        .flatMap(({ middleware: each }) =>
          typeof each === "function"
            ? [each]
            : (each as { middlewares: Array<unknown> }).middlewares,
        )
        .filter((each) => (each as { name?: string }).name === "multerMiddleware");
      expect(kept).toHaveLength(2);
      expect(warnings()).toHaveLength(name.startsWith("entries") ? 2 : 1);
      expect(warnings().at(-1)).toEqual(reads(paths));
      expect(warnings().at(-1)).toContain("is not the first upload handler.");
    },
  );

  it("one for a path reads the uploads that an own handler for every path leaves alone", async () => {
    const read = upload("own");
    await start((use) => {
      use.add(function multerMiddleware(request: Request, response: Response, next: NextFunction) {
        if (request.path.startsWith("/users")) return next();
        read(request, response, next);
      });
      use.add({ path: "/users", middlewares: [upload("users")] });
    });
    expect(await send("/users")).toEqual([201, "users"]);
    expect((await send("/orders"))[1]).toBe("own");
  });

  it("one for a path is there when the one for every path is removed", async () => {
    await start((use) => {
      use.add(upload("one"));
      use.add({ path: "/users", middlewares: [upload("two")] });
      expect(use.remove("multerMiddleware")).toBe(true);
    });
    expect(await send("/users")).toEqual([201, "two"]);
  });

  it("the other middleware of the entry still run", async () => {
    await start((use) => {
      use.add({ path: "/users", middlewares: [upload("one")] });
      use.add({ path: "/users", middlewares: [upload("two"), tagged("other")] });
    });
    expect(await send("/users")).toEqual([201, "one, other"]);
  });

  it("each path can have its own", async () => {
    await start((use) => {
      use.add({ path: "/users", middlewares: [upload("one")] });
      use.add({ path: "/users-of", middlewares: [upload("two")] });
      use.add({ path: "/orders", middlewares: [upload("three")] });
    });
    expect(await send("/users")).toEqual([201, "one"]);
    expect((await send("/orders"))[1]).toBe("three");
    expect(warnings()).toEqual([]);
  });

  it("one for every path after one for a path serves the others, and a warning names that path", async () => {
    await start((use) => {
      use.add({ path: "/orders", middlewares: [upload("one")] });
      use.add(upload("two"));
    });
    expect(await send("/users")).toEqual([201, "two"]);
    expect(warnings()).toEqual([reads("/orders")]);
  });
});

describe("the names of the pipeline", () => {
  it("find, show and remove one of two", async () => {
    const table = jest.spyOn(console, "table").mockImplementation(() => {});
    await start((use) => {
      use.add(tagged("one"));
      use.add(tagged("two"));
      use.add(new Tag("three"));
      use.add(new Tag("four"));
      use.viewMiddlewarePipeline();
      expect(use.getByName("tagged (2)")?.order).toBe(1);
      expect(use.visualizePipeline()).toContain("Tag (2)");
      expect(use.remove("tagged")).toBe(true);
      expect(use.remove("Tag (2)")).toBe(true);
      expect(use.remove("Tag (2)")).toBe(false);
    });
    const shown = table.mock.calls[0][0].map((row: { middleware: string }) => row.middleware);
    table.mockRestore();
    expect(shown).toEqual(["tagged", "tagged (2)", "Tag", "Tag (2)"]);
    expect(await ran()).toBe("two, three");
  });

  it("a health check keeps the middleware that its path has", async () => {
    await start((use) => {
      use.add({ path: "/health", middlewares: [tagged("one")] });
      use.addHealthCheck({ path: "/health" });
      use.addHealthCheck({ path: "/health", detailed: true });
    });
    const response = await fetch(`${app!.baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-ran")).toBe("one");
    expect(middleware.count()).toBe(2);
    expect(warnings()).toEqual([expect.stringContaining("[/health] already is a health check")]);
  });
});

// createTestApp() sets NODE_ENV to "test". These start as an application's
// main.ts does, in a process of their own.
const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule, ExpressoMiddleware } from "@expressots/core";

@controller("/users")
class UsersController {
  @Get("/") list() { return "list"; }
}

class Tag extends ExpressoMiddleware {
  constructor(private readonly tag: string) { super(); }
  use(_request: any, response: any, next: any) { response.append("x-ran", this.tag); next(); }
}
const tagged = (tag: string) =>
  function tagged(_request: any, response: any, next: any) { response.append("x-ran", tag); next(); };

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([UsersController])]);
  globalConfiguration() { this.setGlobalRoutePrefix("/api"); }
  async configureServices() {
    const once = tagged("once");
    this.Middleware.applyPreset("api", {
      security: { headers: false, cors: false, rateLimit: { max: 100 } },
    });
    this.Middleware.security({ rateLimit: { max: 5 } });
    this.Middleware.add(once);
    this.Middleware.add(once);
    this.Middleware.add(tagged("function"));
    this.Middleware.add(new Tag("one"));
    this.Middleware.add(new Tag("two"));
    this.Middleware.add({ path: "/users", middlewares: [tagged("path one")] });
    this.Middleware.add({ path: "/users", middlewares: [once, tagged("path two")] });
  }
}

export async function run() {
  const server = await bootstrap(App);
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const response = await fetch("http://127.0.0.1:" + port + "/api/users");
  const header = (name: string) => response.headers.get(name);
  return {
    ran: header("x-ran"),
    counted: Number(header("x-ratelimit-limit")) - Number(header("x-ratelimit-remaining")),
  };
}
`;

describe.each([undefined, "development"])("in a process with NODE_ENV %s", (environment) => {
  it("everything added runs, one function once for a path, and a request counts once", () => {
    const run = runApplication({
      files: {
        "app.cjs": compileApplication(application, ts.ModuleKind.CommonJS),
        "main.cjs": `require("./app.cjs").run().then(
  (results) => {
    require("node:fs").writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`,
      },
      command: ["main.cjs"],
      installed: ["@expressots/core", "express-rate-limit"],
      // A variable without a value is left out of the process's environment.
      env: { PORT: "0", NO_COLOR: "1", NODE_ENV: environment as string },
    });
    expect(run.results).toEqual({
      ran: "once, function, one, two, path one, once, path two",
      counted: 1,
    });
    const output = run.stdout + run.stderr;
    expect(output).toContain("[tagged] already exists. Skipping...");
    expect(output).toMatch(/\[rateLimit\] already exists.*this\.Middleware\.security\(\)/);
  }, 60_000);
});
