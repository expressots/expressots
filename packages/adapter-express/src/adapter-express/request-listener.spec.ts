// getRequestListener(): a v4 application that answers without a port of
// its own, behind a v5 application in serve(app, { fallback }).
//
// The two halves are run together in their own process, against the built
// packages, because what matters is what the process does: which half
// answers, what it leaves open, how it ends on SIGTERM. The rules of
// starting and stopping are tested in this process.

import "reflect-metadata";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CreateModule, inject, provideSingleton } from "@expressots/core";
import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";

const installed = [...defaultInstalled, "@expressots/micro"];

/** A v4 application with every hook, each of which records that it ran. */
const v4Half = `
import * as fs from "node:fs";
import {
  AppExpress, body, controller, Get, Post, setupAuthorizationForExpress,
} from "@expressots/adapter-express";
import {
  AppError, CreateModule, inject, provideSingleton, RequireAuthentication,
} from "@expressots/core";

const ran = [];
const later = () => new Promise((resolve) => setTimeout(resolve, 50));
// A slow request is answered when main() says so: answerNow.v4().
const answerNow = {};
const told = (half) => new Promise((resolve) => { answerNow[half] = resolve; });

@provideSingleton(LegacyDatabase)
class LegacyDatabase {
  bootstrap() { ran.push("v4 bootstrap"); }
  async shutdown(signal) { await later(); ran.push("v4 shutdown " + signal); }
}

@controller("/orders")
class OrderController {
  constructor(@inject(LegacyDatabase) private readonly database: LegacyDatabase) {}
  @Get("/") list() { return { half: "v4" }; }
  @Post("/") create(@body() order: unknown) { return { half: "v4", order }; }
  @Get("/secret") @RequireAuthentication() secret() { return { secret: true }; }
  @Get("/missing") missing() { throw new AppError("Order 7 not found", 404); }
  @Get("/slow") async slow() { ran.push("slow"); await told("v4"); ran.push("v4 answered"); return {}; }
  @Get("/broken") broken() { throw new Error("the v4 half broke"); }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([OrderController])]);
  globalConfiguration() { this.setGlobalRoutePrefix("/api"); }
  async configureServices() {
    ran.push("configureServices");
    setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware);
    this.Middleware.parse();
    HANDLER
  }
  async postServerInitialization() { ran.push("postServerInitialization"); }
  async serverShutdown(signal) {
    await later();
    ran.push("serverShutdown " + signal);
    fs.writeFileSync("stopped.json", JSON.stringify(ran));
  }
}
`;

/** Both halves, started as the README's main.ts does it, or as it did it before. */
const START = "await serve(app, { port: 0, fallback: await v4.getRequestListener() })";
const START_WITH_STOP_LINE = `await (async () => {
    const fallback = await v4.getRequestListener();
    const stop = () => app.stop().finally(() => v4.stop());
    return serve({ ...app, stop }, { port: 0, fallback });
  })()`;
type Half = "v5" | "v4";
const mixed = (
  handler: string,
  start = START,
  v5Shutdown = "",
  answered: Array<Half> = ["v5", "v4"],
): string => `
import {
  controller as v5Controller, createApp, createModule, GET, inject as v5Inject,
  provideSingleton as v5Singleton,
} from "@expressots/core/next";
import { serve } from "@expressots/micro/node";
${v4Half.replace("HANDLER", handler)}
@v5Singleton()
class Database {
  bootstrap() { ran.push("v5 bootstrap"); }
  async shutdown() { await later(); ran.push("v5 shutdown"); ${v5Shutdown} }
}

@v5Controller("/users")
class UserController {
  database = v5Inject(Database);
  @GET("/") list() { return { half: "v5" }; }
  @GET("/slow") async slow() { ran.push("slow"); await told("v5"); ran.push("v5 answered"); return {}; }
}

const app = createApp([createModule([UserController])], { prefix: "/api" });

async function main() {
  const v4 = new App();
  const server = ${start};

  const base = "http://127.0.0.1:" + server.address().port;
  const ask = async (path, init) => {
    const response = await fetch(base + path, init);
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch {}
    return { status: response.status, body, text };
  };
  const answers = {
    v5: await ask("/api/users"),
    v4: await ask("/api/orders"),
    post: await ask("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item: "book", copies: 2 }),
    }),
    nowhere: await ask("/api/nowhere"),
    guarded: await ask("/api/orders/secret"),
    missing: await ask("/api/orders/missing"),
    broken: await ask("/api/orders/broken"),
  };
  fs.writeFileSync("results.json", JSON.stringify({
    answers,
    started: [...ran],
    sigterm: process.listenerCount("SIGTERM"),
    sighup: process.listenerCount("SIGHUP"),
  }));
  // A request in progress in each half when the signal comes.
  const slow = { v5: ask("/api/users/slow"), v4: ask("/api/orders/slow") };
  while (ran.filter((step) => step === "slow").length < 2) await later();
  // Windows has no SIGTERM: process.kill() ends the process there at once,
  // so the handler is called as the signal would call it.
  if (process.platform === "win32") process.emit("SIGTERM", "SIGTERM");
  else process.kill(process.pid, "SIGTERM");
  // The shutdown has begun once the server takes no more connections.
  while (server.listening) await later();
  for (const half of ${JSON.stringify(answered)}) {
    // A shutdown that does not wait for this request runs a hook meanwhile:
    // the first one takes one later().
    await later();
    await later();
    answerNow[half]();
    await slow[half];
  }
}
main();
`;

interface Answer {
  status: number;
  body?: Record<string, unknown>;
  text: string;
}
interface MixedResults {
  answers: Record<string, Answer>;
  started: Array<string>;
  sigterm: number;
  sighup: number;
}

// Only the request answered last shows that the shutdown waits for its half,
// so each half is the last in one of the two.
describe.each<[string, string, ts.ModuleKind, Array<Half>]>([
  ["CommonJS", "main.cjs", ts.ModuleKind.CommonJS, ["v5", "v4"]],
  ["ES modules", "main.mjs", ts.ModuleKind.ESNext, ["v4", "v5"]],
])("v5 and v4 in one process, as %s", (_name, file, kind, answered) => {
  let run: ApplicationResult;
  let results: MixedResults;

  beforeAll(() => {
    const handler = "this.Middleware.setErrorHandler({ problemJson: true });";
    const source = mixed(handler, START, "", answered);
    run = runApplication({
      files: { [file]: compileApplication(source, kind) },
      command: [file],
      installed,
      env: { NO_COLOR: "1" },
      collect: ["stopped.json"],
    });
    if (!run.results) throw new Error(run.stdout + run.stderr);
    results = run.results as MixedResults;
  }, 90_000);

  it("answers a v5 route with v5 and a v4 route with v4", () => {
    expect(results.answers.v5).toMatchObject({ status: 200, body: { half: "v5" } });
    expect(results.answers.v4).toMatchObject({ status: 200, body: { half: "v4" } });
  });

  it("gives a v4 POST its JSON body", () => {
    expect(results.answers.post.body).toEqual({
      half: "v4",
      order: { item: "book", copies: 2 },
    });
  });

  it("answers what neither half has with v4's 404", () => {
    expect(results.answers.nowhere).toMatchObject({ status: 404, body: { status: 404 } });
  });

  it("lets a v4 guard refuse", () => {
    expect(results.answers.guarded.status).toBe(401);
    expect(results.answers.guarded.text).not.toContain('"secret":true');
  });

  it("answers v4's errors as v4 does", () => {
    expect(results.answers.missing).toMatchObject({
      status: 404,
      body: { detail: "Order 7 not found" },
    });
    expect(results.answers.broken.status).toBe(500);
  });

  it("ran the whole v4 start before v5's, once", () => {
    expect(results.started).toEqual([
      "configureServices",
      "v4 bootstrap",
      "postServerInitialization",
      "v5 bootstrap",
    ]);
  });

  it("leaves signals to serve() and prints no banner", () => {
    expect(results.sigterm).toBe(1);
    expect(results.sighup).toBe(0);
    expect(run.stdout).not.toContain("Port:");
  });

  it("on SIGTERM answers both halves' requests, runs their hooks, v5's first, and exits with 0", () => {
    expect(run.collected["stopped.json"]).toEqual([
      ...results.started,
      "slow",
      "slow",
      ...answered.map((half) => `${half} answered`),
      "v5 shutdown",
      "v4 shutdown SIGTERM",
      "serverShutdown SIGTERM",
    ]);
    expect(run.status).toBe(0);
  });
});

describe("other ways the two halves stop", () => {
  const stopped = (source: string): { hooks: Array<string>; run: ApplicationResult } => {
    const run = runApplication({
      files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      installed,
      env: { NO_COLOR: "1" },
      collect: ["stopped.json"],
    });
    const ran = (run.collected["stopped.json"] ?? []) as Array<string>;
    return { run, hooks: ran.filter((step) => /shutdown/i.test(step)) };
  };

  it("runs v4's hooks once when main.ts still stops v4 itself", () => {
    const { run, hooks } = stopped(mixed("", START_WITH_STOP_LINE));
    // That line passes no signal on.
    expect(hooks).toEqual(["v5 shutdown", "v4 shutdown undefined", "serverShutdown undefined"]);
    expect(run.stdout.match(/did not stop/g)).toBeNull();
    expect(run.status).toBe(0);
  }, 90_000);

  it("runs v4's hooks when v5's fail, and exits with 1", () => {
    const { run, hooks } = stopped(mixed("", START, `throw new Error("v5 is stuck");`));
    expect(hooks).toEqual(["v5 shutdown", "v4 shutdown SIGTERM", "serverShutdown SIGTERM"]);
    expect(run.stderr).toContain("v5 is stuck");
    expect(run.status).toBe(1);
  }, 90_000);
});

describe("the v4 half on its own", () => {
  const start = (after: string, env: Record<string, string>, handler = ""): ApplicationResult =>
    runApplication({
      files: {
        "main.cjs": compileApplication(
          `${v4Half.replace("HANDLER", handler)}
          import { createServer } from "node:http";
          (async () => {
            const v4 = new App();
            const listener = await v4.getRequestListener();
            ${after}
          })();`,
          ts.ModuleKind.CommonJS,
        ),
      },
      command: ["main.cjs"],
      env: { NO_COLOR: "1", ...env },
      collect: ["stopped.json"],
    });

  it("opens no port in development, not even Studio's, and lets the process end", () => {
    const run = start(
      `fs.writeFileSync("results.json", JSON.stringify({
        servers: process.getActiveResourcesInfo().filter((name) => /server/i.test(name)),
        signals: ["SIGTERM", "SIGINT", "SIGHUP"].map((name) => process.listenerCount(name)),
      }));`,
      { NODE_ENV: "development", EXPRESSOTS_STUDIO_PORT: "0" },
    );

    expect(run.results).toEqual({ servers: [], signals: [0, 0, 0] });
    expect(run.stdout + run.stderr).not.toContain("Studio Agent");
    expect(run.status).toBe(0);
  }, 90_000);

  it("is in production when NODE_ENV says so: an error's stack is not sent", () => {
    const run = start(
      `const server = createServer(listener).listen(0, async () => {
        const answer = await fetch("http://127.0.0.1:" + server.address().port + "/api/orders/broken");
        fs.writeFileSync("results.json", JSON.stringify({
          status: answer.status, text: await answer.text(), env: listener.get("env"),
        }));
        process.exit(0);
      });`,
      { NODE_ENV: "production" },
    );

    const { status, text, env } = run.results as { status: number; text: string; env: string };
    expect(status).toBe(500);
    expect(env).toBe("production");
    expect(text).not.toContain("the v4 half broke");
  }, 90_000);

  it("ends a check run before the hooks that connect to things", () => {
    const run = start(`fs.writeFileSync("results.json", "true");`, {
      EXPRESSOTS_CHECK: "1",
    });

    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Check passed: 1 controller, 6 routes");
    expect(run.results).toBeUndefined();
  }, 90_000);
});

describe("starting and stopping", () => {
  let ran: Array<string> = [];
  let refuse: Error | undefined;
  const servers: Array<Server> = [];

  @provideSingleton(Connection)
  class Connection {
    bootstrap(): void {
      if (refuse) throw refuse;
      ran.push("bootstrap");
    }
    shutdown(): void {
      ran.push("shutdown");
    }
  }

  @controller("/connection")
  class ConnectionController {
    constructor(@inject(Connection) private readonly connection: Connection) {}
    @Get("/") get(): unknown {
      return { ok: true };
    }
  }

  class Unprovided {}

  @controller("/unbound")
  class UnboundController {
    constructor(@inject(Unprovided) private readonly missing: Unprovided) {}
    @Get("/") get(): unknown {
      return this.missing;
    }
  }

  class App extends AppExpress {
    constructor(controllers: Array<NewableFunction> = [ConnectionController]) {
      super();
      this.configContainer([CreateModule(controllers as never)], { controllers: "listed" });
    }
    protected configureServices(): void {
      ran.push("configureServices");
    }
    protected serverShutdown(): void {
      ran.push("serverShutdown");
    }
  }

  async function statusOf(listener: RequestListener): Promise<number> {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return get((server.address() as AddressInfo).port);
  }
  const get = async (port: number): Promise<number> =>
    (await fetch(`http://127.0.0.1:${port}/connection`)).status;

  beforeEach(() => {
    ran = [];
    refuse = undefined;
  });
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.close();
      server.closeAllConnections();
    }
  });

  it("starts once and gives the same listener, called twice at once or later", async () => {
    const app = new App();
    const [first, second] = await Promise.all([app.getRequestListener(), app.getRequestListener()]);

    expect(second).toBe(first);
    expect(await app.getRequestListener()).toBe(first);
    expect(await statusOf(first)).toBe(200);
    expect(ran).toEqual(["configureServices", "bootstrap"]);
  });

  it("opens a port for the same application when listen() follows", async () => {
    const app = new App();
    const listener = await app.getRequestListener();
    await app.listen(0);

    expect(await get(await app.getPort())).toBe(200);
    expect(await statusOf(listener)).toBe(200);
    expect(ran).toEqual(["configureServices", "bootstrap"]);

    await app.stop();
    expect(ran.slice(2)).toEqual(["shutdown", "serverShutdown"]);
    expect(process.listenerCount("SIGHUP")).toBe(0);
  });

  it("gives the running application's listener after listen()", async () => {
    const app = new App();
    await app.listen(0);

    expect(await statusOf(await app.getRequestListener())).toBe(200);
    expect(ran).toEqual(["configureServices", "bootstrap"]);
    await app.stop();
  });

  it("rejects with the error listen() gives when the wiring is wrong", async () => {
    const error = await new App([UnboundController]).getRequestListener().catch((e: unknown) => e);
    const expected = await new App([UnboundController]).listen(0).catch((e: unknown) => e);

    expect(error).toMatchObject({ name: "FrameworkError", code: "EXP1001" });
    expect((error as Error).message).toBe((expected as Error).message);
    expect(ran).not.toContain("bootstrap");
  });

  it("rejects when a provider's bootstrap() fails, and again when asked again", async () => {
    refuse = new Error("no database");
    const app = new App();

    await expect(app.getRequestListener()).rejects.toBe(refuse);
    await expect(app.getRequestListener()).rejects.toBe(refuse);
    await expect(app.listen(0)).rejects.toBe(refuse);
    expect(ran).toEqual(["configureServices"]);
  });

  it("runs the shutdown hooks once, however often stop() is called", async () => {
    const app = new App();
    await app.getRequestListener();
    await Promise.all([app.stop(), app.stop()]);
    await app.stop();

    expect(ran).toEqual(["configureServices", "bootstrap", "shutdown", "serverShutdown"]);
  });

  it("says where the HTTP server is when a hook asks for this application's", async () => {
    const app = new App();
    await app.getRequestListener();

    await expect(app.getHttpServer()).rejects.toThrow("Use the server that serve() returns");
    await expect(app.getPort()).rejects.toThrow("Use the server that serve() returns");
  });
});

describe("setStudio()", () => {
  // The agent starts before configureServices(): what the comment says.
  // Ports below 32768: Linux gives higher ones to listen(0), so another test could hold them.
  const studioPort = (hook: string): string | undefined => {
    const run = runApplication({
      files: {
        "main.cjs": compileApplication(
          `import { AppExpress } from "@expressots/adapter-express";
          import { CreateModule } from "@expressots/core";
          class App extends AppExpress {
            private readonly modules = this.configContainer([CreateModule([])]);
            ${hook}() { this.setStudio({ port: 25871 }); }
          }
          new App().listen(0).then(() => process.exit(0));`,
          ts.ModuleKind.CommonJS,
        ),
      },
      command: ["main.cjs"],
      env: { NODE_ENV: "development", NO_COLOR: "1", EXPRESSOTS_STUDIO_PORT: "25872" },
    });
    return /Studio Agent listening on ws:\/\/[^:]+:(\d+)/.exec(run.stdout)?.[1];
  };

  it("takes effect in globalConfiguration(), and not in configureServices()", () => {
    expect(studioPort("globalConfiguration")).toBe("25871");
    expect(studioPort("configureServices")).toBe("25872");
  }, 150_000);
});
