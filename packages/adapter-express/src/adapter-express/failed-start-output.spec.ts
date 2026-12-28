// A start that fails says why, whatever the caller does with the error.
//
// AppExpress holds the output back until the application is built. What a
// caller sees of a failure is decided when its process ends, so every test
// here starts a real application in a process of its own.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import * as ts from "typescript";
import {
  applicationEnvironment,
  compileApplication,
  createApplicationFolder,
  removeApplicationFolder,
} from "../../test/support/run-application";

// Above the 30 s that run() gives a process, which then says what it had printed.
jest.setTimeout(40_000);

interface Step {
  /** Members of the application's class. */
  app?: string;
  /** Members of its controller. */
  controller?: string;
  /** Body of a provider's `bootstrap()`. */
  provider?: string;
  /** Second argument of `bootstrap()`. */
  options?: string;
  /** What the output has to say, when it is not what `stop()` throws. */
  says?: string;
  /** The step comes before the application prints anything. */
  early?: true;
}

const REASON = "the database is not there";

/** Every step of a start that can throw. A new one is a line here. */
const steps: Record<string, Step> = {
  "environment files": {
    options: `{ envFileConfig: { ciMode: false, autoCreateTemplate: false } }`,
    says: "Missing required environment file: .env.staging",
    early: true,
  },
  "a field initializer": { app: `private readonly database = stop();` },
  "the class's constructor": { app: `constructor() { super(); stop(); }` },
  "globalConfiguration()": { app: `globalConfiguration() { hello(); stop(); }` },
  "configureServices()": { app: `async configureServices() { stop(); }` },
  "an option refused in globalConfiguration()": {
    app: `globalConfiguration() { hello(); this.setTrustProxy(true as never); }`,
    says: "EXP4006",
  },
  "a middleware that is set up wrong": {
    app: `async configureServices() { this.Middleware.security({ cors: { origin: "*", credentials: true } }); }`,
    says: "EXP4005",
  },
  "a guard without authorization": {
    controller: `@RequireRoles("admin") @Get("/guarded") guarded() {}`,
    says: "EXP4004",
  },
  "a dependency that is not bound": {
    controller: `@inject(Symbol.for("Mailer")) mailer: unknown;`,
    says: "EXP1001",
  },
  "a taken port": { options: `{ port: Number(process.env.TAKEN) }`, says: "EXP4001" },
  "postServerInitialization()": { app: `async postServerInitialization() { stop(); }` },
  "a provider's bootstrap()": { provider: `stop();` },
};

const head = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule, inject, provideSingleton, RequireRoles } from "@expressots/core";

const stop = (): never => { throw new Error("${REASON}"); };
const hello = () => {
  console.log("held one");
  process.stderr.write("held two\\n");
  console.error("held three");
};
`;

const application = (step: Step, start: string): string => `${head}
@provideSingleton(Database)
class Database { bootstrap() { ${step.provider ?? ""} } }

@controller("/")
class HomeController {
  constructor(@inject(Database) readonly database: Database) {}
  @Get("/") home() { return { ok: true }; }
  ${step.controller ?? ""}
}

class Base extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HomeController])]);
  globalConfiguration() { hello(); }
}
class App extends Base { ${step.app ?? ""} }

${start}
`;

/** Starts the application, as `main.ts` does. */
const boot = (step: Step): string => `bootstrap(App, ${step.options ?? "{ port: 0 }"})`;

/** What a caller does with the error. */
const callers: Record<string, string> = {
  "process.exit(1)": `.catch((e) => { console.error("caller:", e.message); process.exit(1); })`,
  // No port is left open, so the process ends by itself.
  "process.exitCode = 1": `.catch((e) => {
    console.error("caller:", e.message);
    process.exitCode = 1;
    setTimeout(() => { console.log("still running"); process.exit(); }, 1500).unref();
  })`,
};

interface Run {
  stdout: string;
  stderr: string;
  /** Both, as a terminal shows them when one is read after the other. */
  all: string;
  status: number;
}

let dir: string;
let holder: Server;
let files = 0;

/** Run source as an application in its own process, until that ends. */
function run(source: string, env: Record<string, string> = {}): Promise<Run> {
  const file = `main-${files++}.cjs`;
  fs.writeFileSync(path.join(dir, file), compileApplication(source, ts.ModuleKind.CommonJS));
  const taken = String((holder.address() as AddressInfo).port);
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [file],
      {
        cwd: dir,
        timeout: 30_000,
        killSignal: "SIGKILL",
        // Neither development, which takes over a port, nor a test run.
        env: applicationEnvironment({ NODE_ENV: "staging", NO_COLOR: "1", TAKEN: taken, ...env }),
      },
      (error, stdout, stderr) => {
        if (child.killed) {
          reject(new Error(`Still running after 30 s, and killed: ${file}\n${stdout}${stderr}`));
          return;
        }
        resolve({
          stdout,
          stderr,
          all: stdout + stderr,
          status: error ? (error.code as unknown as number) : 0,
        });
      },
    );
  });
}

/** Run a few at a time: each is a process. */
async function runAll(sources: Array<[string, string]>): Promise<Map<string, Run>> {
  const waiting = [...sources];
  const runs = new Map<string, Run>();
  const worker = async (): Promise<void> => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      runs.set(next[0], await run(next[1]));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return runs;
}

const times = (text: string, part: string): number => text.split(part).length - 1;

beforeAll(async () => {
  dir = createApplicationFolder();
  holder = createServer((_, response) => response.end("held"));
  await new Promise<void>((resolve) => holder.listen(0, resolve));
});
afterAll(async () => {
  removeApplicationFolder(dir);
  await new Promise((resolve) => holder.close(resolve));
});

/** The output names the reason, after what the application printed before. */
function expectReason(result: Run, step: Step): void {
  expect(result.all).toContain(step.says ?? REASON);
  expect(result.status).toBe(1);
  if (step.early) return;
  expect(result.stdout).toMatch(/^held one\r?\nheld two\r?\nheld three\r?\n/);
  for (const line of ["held one", "held two", "held three"]) {
    expect(times(result.all, line)).toBe(1);
  }
}

describe("a start that fails", () => {
  const all = Object.entries(steps);
  let runs: Map<string, Run>;

  beforeAll(async () => {
    const sources = all.flatMap(([name, step]): Array<[string, string]> => [
      [name, application(step, `${boot(step)};`)],
      ...Object.entries(callers).map(([caller, handle]): [string, string] => [
        `${name}, ${caller}`,
        application(step, `${boot(step)}${handle};`),
      ]),
    ]);
    runs = await runAll(sources);
  }, 330_000); // 36 processes, four at a time.

  describe.each(Object.keys(callers))("for a caller with %s", (caller) => {
    it.each(all)("in %s: gives the reason and the caller's own line", (name, step) => {
      const result = runs.get(`${name}, ${caller}`)!;
      expectReason(result, step);
      expect(times(result.stderr, "caller:")).toBe(1);
      expect(times(result.all, "Bootstrap failed")).toBe(1);
      expect(result.stdout).not.toContain("still running");
    });
  });

  it.each(all)("in %s: gives the reason when nobody catches it", (name, step) => {
    expectReason(runs.get(name)!, step);
  });
});

describe("output held back when the process ends", () => {
  const noStep: Step = {};

  it.each<[string, string, string]>([
    [
      "new App(), caught",
      `private readonly database = stop();`,
      `try { new App(); } catch (e) { console.error("caller:", (e as Error).message); process.exit(1); }`,
    ],
    ["new App(), not caught", `private readonly database = stop();`, `new App();`],
    [
      "listen()",
      `async configureServices() { stop(); }`,
      `new App().listen(0).catch((e) => { console.error("caller:", e.message); process.exit(1); });`,
    ],
    [
      "getRequestListener()",
      `async configureServices() { stop(); }`,
      `new App().getRequestListener().catch((e) => { console.error("caller:", e.message); process.exit(1); });`,
    ],
    [
      "process.exit() in the application's own code",
      `async configureServices() { console.error("${REASON}"); process.exit(1); }`,
      `bootstrap(App, { port: 0 });`,
    ],
    [
      "process.exit() once a line is written",
      `async configureServices() {
        await new Promise(() => process.stderr.write("${REASON}\\n", () => process.exit(1)));
      }`,
      `bootstrap(App, { port: 0 });`,
    ],
  ])("is printed: %s", async (_, app, start) => {
    expectReason(await run(application({ app }, start)), noStep);
  });

  it("is printed for an application without configContainer()", async () => {
    const result = await run(
      `${head} class App extends AppExpress { globalConfiguration() { hello(); } }
       bootstrap(App, { port: 0 }).catch(() => undefined);`,
    );
    expectReason(result, { says: "No container provided for application configuration" });
  });

  it("is printed by disableBuffering(), as createTestApp() and micro() ask for", async () => {
    const result = await run(
      application(noStep, `new App(); AppExpress.disableBuffering(); console.log("after");`),
    );
    expect(result).toMatchObject({ all: "held one\nheld two\nheld three\nafter\n", status: 0 });
  });

  it("is printed by disableBuffering() after globalConfiguration() failed too", async () => {
    const result = await run(
      application(
        steps["globalConfiguration()"],
        `try { new App(); } catch { AppExpress.disableBuffering(); } console.log("after");`,
      ),
    );
    expect(result).toMatchObject({ all: "held one\nheld two\nheld three\nafter\n", status: 0 });
  });
});

describe("an application that goes on after a failed start", () => {
  it.each(["a field initializer", "globalConfiguration()"])(
    "has its console back, and can start again: %s",
    async (name) => {
      const result = await run(
        application(
          steps[name],
          `class Good extends Base {}
           bootstrap(App, { port: 0 }).catch(async (e) => {
             console.log("caught:", e.message);
             console.log("exit handlers:", process.listenerCount("exit"));
             await bootstrap(Good, { port: 0 });
             console.log("started");
             process.exit(0);
           });`,
        ),
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(
        /^held one\nheld two\nheld three\ncaught: .*\nexit handlers: 0\nheld one\nheld two\nheld three\n[^]*started\n$/,
      );
    },
  );

  it("has its console back after new App() failed in globalConfiguration()", async () => {
    const result = await run(
      application(
        steps["globalConfiguration()"],
        `try { new App(); } catch (e) { console.log("caught:", (e as Error).message); }
         console.log("exit handlers:", process.listenerCount("exit"));`,
      ),
    );
    expect(result.stdout).toBe(
      `held one\nheld two\nheld three\ncaught: ${REASON}\nexit handlers: 0\n`,
    );
  });

  it("prints with functions that were saved during the start and put back", async () => {
    const result = await run(
      application(
        {
          app: `globalConfiguration() {
            saved = { log: console.log, error: console.error, write: process.stdout.write };
            console.log("held");
            stop();
          }`,
        },
        `bootstrap(App, { port: 0 }).catch(async (e) => {
           console.log = saved.log;
           console.error = saved.error;
           process.stdout.write = saved.write;
           console.log("log");
           process.stdout.write("write\\n");
           console.error("caller:", e.message);
           await bootstrap(class extends Base {}, { port: 0 });
           process.stdout.write("started\\n");
           process.exit(3);
         });
         var saved: any;`,
      ),
    );
    expect(result.stderr).toMatch(/^.*Bootstrap failed: .*\ncaller: .*\n$/);
    expect(result.stdout).toMatch(/^held\n[^]*log\nwrite\nheld one\n[^]*started\n$/);
    expect(result.status).toBe(3);
  });
});

describe("with a core or an adapter from before this", () => {
  // Core lets the output go through two static methods of the adapter.
  it("prints the reason when the adapter has no method to let the output go", async () => {
    const without = `static stopBuffering = undefined as never; static flushBufferedLogs = undefined as never;`;
    const result = await run(
      application(
        { app: `${without} private readonly database = stop();` },
        `${boot({})}${callers["process.exit(1)"]};`,
      ),
    );
    expectReason(result, {});
    expect(result.all).toContain("caller:");
  });

  // What bootstrap() of core 4.6.1 and older does with the class.
  it("prints the reason when core does not let the output go", async () => {
    const result = await run(
      application(
        steps["a field initializer"],
        `(async () => { App.startLogBuffering(); new App(); })()${callers["process.exit(1)"]};`,
      ),
    );
    expectReason(result, {});
    expect(result.all).toContain("caller:");
  });
});
