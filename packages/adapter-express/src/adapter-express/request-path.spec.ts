// What a request carries on its way to a controller: the facts of the
// route that handles it, and the user it was made by.
//
// Both are read through the request, by guards, exception filters and
// handlers. How they are stored changed to make the request cheaper to
// handle; what a reader sees must not have. A real application is started
// in its own process and asked.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get, principal, request } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

@controller("/route")
class RouteController {
  // What the framework says about the route, read from the request.
  @Get("/facts")
  facts(@request() req: Record<string, any>) {
    const before = {
      controller: req.__expressotsController?.name,
      method: req.__expressotsMethod,
      controllerName: req.__expressotsControllerName,
      controllerGuards: Array.isArray(req.__expressotsControllerGuards),
      methodGuards: Array.isArray(req.__expressotsMethodGuards),
      // Fields the framework wrote onto the request object itself.
      written: Object.keys(req).filter((name) => name.startsWith("__expressots")),
    };
    req.__expressotsMethod = "assigned";
    return { ...before, afterAssigning: req.__expressotsMethod };
  }

  // A second route of the same controller has its own facts.
  @Get("/other")
  other(@request() req: Record<string, any>) {
    return { method: req.__expressotsMethod };
  }
}

@controller("/who")
class WhoController {
  // The user of a request in an application with no auth provider.
  // The handler is asynchronous; the ones above return a value directly.
  @Get("/")
  async who(@principal() user: {
    details: unknown;
    isAuthenticated(): Promise<boolean>;
    isInRole(role: string): Promise<boolean>;
    isResourceOwner(id: unknown): Promise<boolean>;
  }) {
    return {
      details: user.details,
      authenticated: await user.isAuthenticated(),
      admin: await user.isInRole("admin"),
      owner: await user.isResourceOwner(1),
      members: Object.keys(user).sort(),
    };
  }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([RouteController, WhoController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address();
  const baseUrl = "http://127.0.0.1:" + (address as { port: number }).port;
  const get = async (path: string) => (await fetch(baseUrl + path)).json();
  return {
    facts: await get("/route/facts"),
    other: await get("/route/other"),
    // Asked again after another route was served in between.
    factsAgain: await get("/route/facts"),
    who: await get("/who"),
  };
}
`;

// The same application with its user looked up by an auth provider. The
// provider is bound once the server is listening: an application can do
// that, so the server asks for every request whether there is one.
const applicationWithProvider = `
import { AppExpress, controller, Get, principal, TYPE } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

@controller("/who")
class WhoController {
  @Get("/")
  async who(@principal() user: {
    details: unknown;
    isAuthenticated(): Promise<boolean>;
    isInRole(role: string): Promise<boolean>;
  }) {
    return {
      details: user.details,
      authenticated: await user.isAuthenticated(),
      admin: await user.isInRole("admin"),
    };
  }
}

// Answers a turn of the event loop later, as a provider that reads a
// token store does, and fails when it is told to.
class HeaderProvider {
  async getUser(req: { headers: Record<string, unknown> }) {
    await new Promise((resolve) => setImmediate(resolve));
    if (req.headers["x-fail"]) throw new Error("the token store is down");
    const name = req.headers["x-user"];
    return {
      details: name ? { name } : null,
      isAuthenticated: async () => Boolean(name),
      isInRole: async (role: string) => name === "root" && role === "admin",
      isResourceOwner: async () => false,
    };
  }
}

let container: { bind(key: unknown): { toConstantValue(value: unknown): unknown } };

class App extends AppExpress {
  private readonly appContainer = this.configContainer([CreateModule([WhoController])]);
  globalConfiguration() {}
  async configureServices() {
    container = this.appContainer.Container as never;
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address();
  const url = "http://127.0.0.1:" + (address as { port: number }).port + "/who";
  const ask = async (headers: Record<string, string>) => {
    const response = await fetch(url, { headers });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const beforeBinding = await ask({ "x-user": "root" });
  container.bind(TYPE.AuthProvider).toConstantValue(new HeaderProvider());
  return {
    beforeBinding,
    known: await ask({ "x-user": "root" }),
    other: await ask({ "x-user": "someone" }),
    nobody: await ask({}),
    failing: await ask({ "x-fail": "1" }),
    // The server still answers after a provider failed.
    afterFailing: await ask({ "x-user": "root" }),
  };
}
`;

const main = `const fs = require("node:fs");
require("./app.cjs").run().then(
  (results) => {
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`;

const filesOf = (source: string): Record<string, string> => ({
  "app.cjs": compileApplication(source, ts.ModuleKind.CommonJS),
  "main.cjs": main,
});

const start = (source: string): ApplicationResult =>
  runApplication({
    files: filesOf(source),
    command: ["main.cjs"],
    env: { PORT: "0", NO_COLOR: "1", NODE_ENV: "production" },
  });

let run: ApplicationResult;
let runWithProvider: ApplicationResult;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let results: Record<string, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let provided: Record<string, any>;

beforeAll(() => {
  run = start(application);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  results = run.results as Record<string, any>;
  runWithProvider = start(applicationWithProvider);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  provided = runWithProvider.results as Record<string, any>;
}, 240_000);

it("starts and answers every request", () => {
  expect(run.status).toBe(0);
  expect(results).toBeDefined();
  expect(runWithProvider.status).toBe(0);
  expect(provided).toBeDefined();
});

describe("what the framework says about the route", () => {
  it("is readable from the request, as before", () => {
    expect(results.facts).toMatchObject({
      controller: "RouteController",
      method: "facts",
      controllerName: "RouteController",
      controllerGuards: true,
      methodGuards: true,
    });
  });

  it("belongs to the route that is handling the request", () => {
    expect(results.other).toEqual({ method: "other" });
    expect(results.factsAgain.method).toBe("facts");
  });

  it("is not written onto the request object", () => {
    expect(results.facts.written).toEqual([]);
  });

  it("can still be assigned on one request", () => {
    expect(results.facts.afterAssigning).toBe("assigned");
  });
});

describe("the user of a request, with no auth provider", () => {
  it("is nobody: not authenticated, in no role, owner of nothing", () => {
    expect(results.who).toMatchObject({
      details: null,
      authenticated: false,
      admin: false,
      owner: false,
    });
  });

  it("has the members it always had", () => {
    expect(results.who.members).toEqual([
      "details",
      "isAuthenticated",
      "isInRole",
      "isResourceOwner",
    ]);
  });
});

describe("the user of a request, with an auth provider", () => {
  it("is nobody until the provider is bound", () => {
    expect(provided.beforeBinding).toEqual({
      status: 200,
      body: { details: null, authenticated: false, admin: false },
    });
  });

  it("is the provider's answer from the request after it is bound", () => {
    expect(provided.known).toEqual({
      status: 200,
      body: { details: { name: "root" }, authenticated: true, admin: true },
    });
    expect(provided.other).toEqual({
      status: 200,
      body: { details: { name: "someone" }, authenticated: true, admin: false },
    });
    expect(provided.nobody).toEqual({
      status: 200,
      body: { details: null, authenticated: false, admin: false },
    });
  });

  it("is an error for the request when the provider fails, and only for that one", () => {
    expect(provided.failing.status).toBe(500);
    expect(provided.afterFailing.status).toBe(200);
    expect(provided.afterFailing.body.details).toEqual({ name: "root" });
  });
});
