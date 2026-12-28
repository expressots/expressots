// Three promises of starting and stopping: stop() closes the server whatever
// the hooks before it do, listen() is in the environment NODE_ENV names, and a
// signal during the start of getRequestListener() runs the shutdown hooks.
//
// What a signal does is the process's own business, so those tests run a
// process against the built packages. The others use a real server here.

import "reflect-metadata";
import {
  CreateModule,
  inject,
  LifecycleRegistry,
  Logger,
  provideSingleton,
} from "@expressots/core";
import { createTestApp } from "@expressots/core/testing";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Server } from "node:http";
import { connect } from "node:net";
import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";

type Fails = (() => void | Promise<void>) | undefined;
let providerFails: Fails;
let serverFails: Fails;
let ran: Array<string> = [];

@provideSingleton(Connection)
class Connection {
  shutdown(): void | Promise<void> {
    ran.push("shutdown");
    return providerFails?.();
  }
}

@controller("/connection")
class ConnectionController {
  constructor(@inject(Connection) private readonly connection: Connection) {}
  @Get("/") get(): unknown {
    return { ok: true };
  }
  @Get("/broken") broken(): unknown {
    throw new Error("no such connection");
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([ConnectionController])], { controllers: "listed" });
  }
  protected serverShutdown(): void | Promise<void> {
    ran.push("serverShutdown");
    return serverFails?.();
  }
}

const accepts = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });

describe("stop() when a hook fails", () => {
  const stuck = new Error("the queue is stuck");
  const throws = (): void => {
    throw stuck;
  };
  const rejects = (): Promise<void> => Promise.reject(stuck);
  let app: App;
  let server: Server;
  const listen = async (): Promise<number> => {
    server = await (await app.listen(0)).getHttpServer();
    return app.getPort();
  };

  beforeEach(() => {
    ran = [];
    providerFails = serverFails = undefined;
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    app = new App();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    server.close(); // where stop() did not
  });

  it.each([
    ["throws", throws],
    ["rejects", rejects],
  ])("closes the server when serverShutdown() %s, and rejects with the error", async (_, fails) => {
    serverFails = fails;
    const signals = process.listenerCount("SIGTERM");
    const port = await listen();
    expect(await accepts(port)).toBe(true);

    await expect(app.stop()).rejects.toBe(stuck);

    expect(server.listening).toBe(false);
    expect(await accepts(port)).toBe(false);
    expect(process.listenerCount("SIGTERM")).toBe(signals);
  });

  it.each<[string, Fails]>([
    ["rejects", rejects],
    ["rejects without an error", () => Promise.reject()],
  ])("goes on after a provider's shutdown() that %s, which is logged", async (_, fails) => {
    providerFails = fails;
    await listen();
    await app.stop();

    expect(ran).toEqual(["shutdown", "serverShutdown"]);
    expect(server.listening).toBe(false);
    expect(jest.mocked(Logger.prototype.error).mock.calls.flat().join()).toContain("Connection");
  });

  it("rejects with the first of two errors, and logs the second", async () => {
    const first = new Error("the providers could not be shut down");
    jest.spyOn(LifecycleRegistry.prototype, "executeShutdown").mockRejectedValue(first);
    serverFails = throws;
    await listen();

    await expect(app.stop()).rejects.toBe(first);

    expect(ran).toEqual(["serverShutdown"]);
    expect(server.listening).toBe(false);
    expect(jest.mocked(Logger.prototype.error).mock.calls.flat().join()).toContain(stuck.message);
  });
});

describe("stop() from a start hook of getRequestListener()", () => {
  // No timeout ever fires here: a stop() that waited for the start, for
  // however long, would never end. Nothing else in it needs one.
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ["Date", "nextTick", "performance", "queueMicrotask", "setImmediate"],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("runs the shutdown hooks at once, and does not wait for the start it is part of", async () => {
    ran = [];
    providerFails = serverFails = undefined;
    class Leaving extends App {
      protected async postServerInitialization(): Promise<void> {
        await this.stop();
      }
    }
    await new Leaving().getRequestListener();
    expect(ran).toEqual(["shutdown", "serverShutdown"]);
  });
});

describe("the environment of listen()", () => {
  const before = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = before;
    jest.restoreAllMocks();
  });

  const started = async (
    nodeEnv: string | undefined,
    given?: "development",
  ): Promise<{ env: unknown; development: boolean; text: string }> => {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
    serverFails = providerFails = undefined;
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const app = new App();
    if (given) app["environment"] = given; // as bootstrap() does
    await app.listen(0);
    try {
      const url = `http://127.0.0.1:${await app.getPort()}/connection/broken`;
      return {
        env: app["app"].get("env"),
        development: await app.isDevelopment(),
        text: await (await fetch(url)).text(),
      };
    } finally {
      await app.stop();
    }
  };

  it("is production when NODE_ENV says so, for Express too", async () => {
    const { env, development, text } = await started("production");
    expect(env).toBe("production");
    expect(development).toBe(false);
    expect(text).not.toContain("no such connection");
  });

  it("is development without NODE_ENV", async () => {
    expect(await started(undefined)).toMatchObject({ env: "development", development: true });
  });

  it("is test when NODE_ENV says so", async () => {
    expect(await started("test")).toMatchObject({ env: "test", development: false });
  });

  it("is staging when NODE_ENV says so", async () => {
    expect(await started("staging")).toMatchObject({ env: "staging", development: false });
  });

  describe("under createTestApp()", () => {
    class WithDevRoute extends App {
      protected async configureServices(): Promise<void> {
        if (!(await this.isDevelopment())) return;
        this.Middleware.add(((req: Request, res: Response, next: NextFunction) =>
          req.path === "/dev" ? res.json({ dev: true }) : next()) as RequestHandler);
      }
    }
    let app: Awaited<ReturnType<typeof createTestApp>>;
    const before = process.env.NODE_ENV;

    beforeAll(async () => {
      serverFails = providerFails = undefined;
      app = await createTestApp(WithDevRoute as never, { autoCleanup: false, shutdown: true });
    });
    afterAll(async () => {
      await app.cleanup();
      process.env.NODE_ENV = before;
    });

    it("leaves out what an application has behind isDevelopment()", async () => {
      await app.request.get("/dev").expectStatus(404).execute();
    });
  });

  it("is the one bootstrap() set, whatever NODE_ENV says", async () => {
    expect(await started("production", "development")).toMatchObject({ env: "development" });
  });
});

interface Hooks {
  /** Statements of `bootstrap()`, `serverShutdown()`, and `main()` before the start. */
  bootstrap?: string;
  serverShutdown?: string;
  before?: string;
  /** What `main()` starts. */
  start?: string;
  /** How long `main()` waits for the end after it, in milliseconds. */
  patience?: number;
}
const ALONE = "await v4.getRequestListener()";
const SERVED = "await serve(app, { port: 0, fallback: await v4.getRequestListener() })";

/** Run an application that gets its signal from one of its own hooks, and collect what ran. */
function run(hooks: Hooks): ApplicationResult & { ran: Array<string> } {
  const source = `
    import * as fs from "node:fs";
    import { AppExpress, controller, Get } from "@expressots/adapter-express";
    import { CreateModule, inject, provideSingleton } from "@expressots/core";
    import { createApp, createModule, provideSingleton as v5Singleton } from "@expressots/core/next";
    import { serve } from "@expressots/micro/node";

    const note = (step) => fs.appendFileSync("ran.txt", step + "\\n");
    const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    // For an order that a machine busy with something else does not change.
    const until = async (step) => {
      while (!fs.readFileSync("ran.txt", "utf-8").includes(step)) await later(10);
    };
    // Windows has no signal to send: process.kill() ends the process there.
    const signal = (name = "SIGTERM") =>
      process.platform === "win32" ? process.emit(name, name) : process.kill(process.pid, name);

    @provideSingleton(Database)
    class Database {
      async bootstrap() { ${hooks.bootstrap ?? 'signal(); await later(100); note("bootstrap");'} }
      async shutdown(name) { await later(20); note("shutdown " + name); }
    }
    @controller("/orders")
    class OrderController {
      constructor(@inject(Database) database) {}
      @Get("/") list() { return []; }
    }
    const appOf = (Base) => class extends Base {
      modules = this.configContainer([CreateModule([OrderController])]);
      configureServices() { note("configureServices"); }
      async serverShutdown(name) {
        await later(20);
        note("serverShutdown " + name);
        ${hooks.serverShutdown ?? ""}
      }
    };
    const App = appOf(AppExpress);
    const anotherCopy = () => {
      for (const file of Object.keys(require.cache)) {
        if (/adapter-express.lib/.test(file)) delete require.cache[file];
      }
      const copy = require("@expressots/adapter-express").AppExpress;
      if (copy === AppExpress) throw new Error("It is the same copy.");
      return copy;
    };
    @v5Singleton()
    class V5Database {
      bootstrap() { note("v5 bootstrap"); }
      shutdown() { note("v5 shutdown"); }
    }
    const app = createApp([createModule([V5Database])]);
    async function main() {
      const v4 = new App();
      ${hooks.before ?? ""}
      ${hooks.start ?? ALONE};
      note("started");
      setInterval(() => undefined, 1000);
      await later(${hooks.patience ?? 1500});
      note("not ended");
      process.exit(9);
    }
    void main();
  `;
  const result = runApplication({
    files: {
      "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS),
      "run.cjs": `const { spawnSync } = require("node:child_process");
        const fs = require("node:fs");
        const child = spawnSync(process.execPath, ["main.cjs"], { encoding: "utf-8", timeout: 20_000, killSignal: "SIGKILL" });
        process.stdout.write(child.stdout + child.stderr);
        const ran = fs.readFileSync("ran.txt", "utf-8").trim().split("\\n");
        fs.writeFileSync("results.json", JSON.stringify({ ran, signal: child.signal }));
        process.exitCode = child.status ?? 99;`,
    },
    command: ["run.cjs"],
    installed: [...defaultInstalled, "@expressots/micro"],
    env: { NO_COLOR: "1" },
  });
  return { ...result, ran: (result.results as { ran: Array<string> }).ran };
}

describe("a signal after listen()", () => {
  it("closes the server when serverShutdown() fails, logs the error, and ends with 1", () => {
    const { ran, status, stdout } = run({
      bootstrap: "",
      serverShutdown: `throw new Error("stuck");`,
      start: `(await (await v4.listen(0)).getHttpServer()).on("close", () => note("closed"));
        signal()`,
    });
    expect(ran).toEqual([
      "configureServices",
      "started",
      "closed",
      "shutdown SIGTERM",
      "serverShutdown SIGTERM",
    ]);
    expect(stdout).toContain("Error during shutdown: stuck");
    expect(status).toBe(1);
  }, 90_000);
});

describe("a signal during the start of getRequestListener()", () => {
  const everything = [
    "configureServices",
    "bootstrap",
    "shutdown SIGTERM",
    "serverShutdown SIGTERM",
  ];

  it.each([
    ["on its own", ALONE],
    ["in front of serve()", SERVED],
  ])(
    "%s: the start ends, its hooks run once, and the process ends with 0",
    (_, start) => {
      const { ran, status, stdout } = run({ start });
      expect(ran).toEqual(everything);
      expect(status).toBe(0);
      expect(stdout).toContain("SIGTERM: the application is still starting.");
    },
    90_000,
  );

  it("is not lost when the start keeps the thread busy until it ends", () => {
    const busy = `signal(); for (const end = Date.now() + 200; Date.now() < end; ); note("bootstrap");`;
    const { ran, status } = run({ bootstrap: busy, start: SERVED });
    expect(ran).toEqual(everything);
    expect(status).toBe(0);
  }, 90_000);

  it.each(["on", "once"])(
    "is left to the application's own handler, added with %s(), which stops and cleans up",
    (add) => {
      const before = `process.${add}("SIGTERM", async () => {
        await v4.stop();
        await until("started");
        note("cleaned up");
        process.exit(7);
      });`;
      // stop() does not wait for the start: this one ends only after it.
      const bootstrap = `signal(); await until("serverShutdown"); note("bootstrap");`;
      const { ran, status, stdout } = run({ before, bootstrap });
      expect(ran).toEqual([
        "configureServices",
        "shutdown undefined",
        "serverShutdown undefined",
        "bootstrap",
        "started",
        "cleaned up",
      ]);
      expect(status).toBe(7);
      expect(stdout).not.toContain("still starting");
    },
    90_000,
  );

  it("is ignored when the application ignores it", () => {
    const { ran, status } = run({
      before: `process.on("SIGINT", () => note("ignored"));`,
      bootstrap: `signal("SIGINT"); await later(100); note("bootstrap");`,
    });
    expect(ran).toEqual(["configureServices", "ignored", "bootstrap", "started", "not ended"]);
    expect(status).toBe(9);
  }, 90_000);

  it("still ends the process by a listener that does so only when it is alone", () => {
    // What signal-exit does, which many packages bring along.
    const before = `const last = () => {
      if (process.listeners("SIGTERM").length > 1) return;
      process.off("SIGTERM", last);
      process.kill(process.pid, "SIGTERM");
    };
    process.on("SIGTERM", last);`;
    expect(run({ before }).ran).toEqual(["configureServices"]);
  }, 90_000);

  it.each([
    ["", ""],
    [", also with a copy of the package each", "AnotherApp = appOf(anotherCopy());"],
  ])(
    "stops two applications that start together, then ends the process%s",
    (_, before) => {
      const { ran, status } = run({
        before: `let AnotherApp = App; ${before}`,
        // The second takes longer, for its start and for its hooks.
        bootstrap: `const nth = (globalThis.nth = (globalThis.nth ?? 0) + 1);
          if (nth === 2) signal();
          await later(100 * nth);
          note("bootstrap");`,
        start:
          "await Promise.all([v4.getRequestListener(), new AnotherApp().getRequestListener()])",
      });
      expect(ran.sort()).toEqual([...everything, ...everything].sort());
      expect(status).toBe(0);
    },
    90_000,
  );

  it("stops an application that had started before this one too, and ends with 1 when that fails", () => {
    const { ran, status, stdout } = run({
      before: "await new App().getRequestListener();",
      bootstrap: `const nth = (globalThis.nth = (globalThis.nth ?? 0) + 1);
        if (nth === 2) signal();
        await later(50);
        note("bootstrap");`,
      serverShutdown: `if ((globalThis.stops = (globalThis.stops ?? 0) + 1) === 2) throw new Error("stuck");`,
    });
    expect(ran.sort()).toEqual([...everything, ...everything].sort());
    expect(stdout).toContain("Error during shutdown: stuck");
    expect(status).toBe(1);
  }, 90_000);

  it("logs a serverShutdown() that fails, and ends with 1", () => {
    const { ran, status, stdout } = run({ serverShutdown: `throw new Error("stuck");` });
    expect(ran).toEqual(everything);
    expect(stdout).toContain("Error during shutdown: stuck");
    expect(status).toBe(1);
  }, 90_000);

  it("stops what had started when the start then fails, says why, and ends with 1", () => {
    const { ran, status, stdout } = run({
      bootstrap: `signal(); await later(50); throw new Error("no database");`,
      start: SERVED,
    });
    expect(ran).toEqual(["configureServices", "shutdown SIGTERM", "serverShutdown SIGTERM"]);
    expect(stdout).toContain("The start failed: no database");
    expect(status).toBe(1);
  }, 90_000);

  it("waits no longer for a start that hangs than for a hook, and ends with 1", () => {
    const { ran, status, stdout } = run({
      bootstrap: `signal(); await later(60_000);`,
      // A tenth is for serverShutdown(): enough on a busy machine too.
      before: "v4.shutdownTimeout = 8000;",
    });
    expect(ran).toEqual(["configureServices", "shutdown SIGTERM", "serverShutdown SIGTERM"]);
    expect(stdout).toContain("The start had not ended after 6400 ms.");
    expect(status).toBe(1);
  }, 90_000);

  it("a second signal ends the process at once", () => {
    const { ran, status } = run({
      bootstrap: `signal(); await later(400); signal(); await later(400); note("bootstrap");`,
    });
    expect(ran).toEqual(["configureServices"]);
    expect(status).toBe(143);
  }, 90_000);
});

describe("a provider whose shutdown() never ends, behind serve()", () => {
  it("leaves serverShutdown() its turn within serve()'s shutdown.timeout, and ends with 1", () => {
    const { ran, status, stdout } = run({
      bootstrap: "",
      before: `Database.prototype.shutdown = () => new Promise(() => undefined);`,
      start: `const listener = await v4.getRequestListener();
        await serve(app, { port: 0, fallback: listener, shutdown: { timeout: 8000 } });
        signal()`,
      patience: 15_000,
    });
    expect(stdout).toContain("shutdown() of Database had not ended after");
    expect(ran).toEqual([
      "configureServices",
      "v5 bootstrap",
      "started",
      "v5 shutdown",
      "serverShutdown SIGTERM",
    ]);
    expect(status).toBe(1);
  }, 90_000);
});

describe("the signal listeners of getRequestListener()", () => {
  const count = (): Array<number> =>
    ["SIGTERM", "SIGINT", "SIGHUP"].map((name) => process.listenerCount(name));

  it("are there while it starts and gone after it, also when the start fails", async () => {
    const none = count();
    let during: Array<number> = [];
    const refuse = new Error("no queue");
    class Counting extends App {
      constructor(private readonly fails: boolean) {
        super();
      }
      protected configureServices(): void {
        during = count();
        if (this.fails) throw refuse;
      }
    }

    const app = new Counting(false);
    await app.getRequestListener();
    expect(during).toEqual([none[0] + 1, none[1] + 1, none[2]]);
    expect(count()).toEqual(none);
    await app.stop();

    await expect(new Counting(true).getRequestListener()).rejects.toBe(refuse);
    expect(count()).toEqual(none);
  });

  it("are there from the start of listen() until the stop", async () => {
    const none = count();
    let during: Array<number> = [];
    class Counting extends App {
      protected configureServices(): void {
        during = count();
      }
    }
    const app = new Counting();
    await app.listen(0);
    expect(during).toEqual(none.map((before) => before + 1));
    await app.stop();
    expect(count()).toEqual(none);
  });
});
