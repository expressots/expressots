// Starting on a port that another process is listening on.
//
// A stand-in for "some other service" holds a port in its own process, and
// a real application is started against that port, through bootstrap() or
// listen().
// Outside development the application must not touch the other process;
// in development it takes the port, as it does after a hot reload left
// the previous run behind.

import { spawn, type ChildProcess } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";
import * as fs from "node:fs";

@controller("/hello")
class HelloController {
  @Get("/") hello() { return { ok: true }; }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HelloController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

const { START, PORT } = process.env;
(START === "listen" ? new App().listen(Number(PORT)) : bootstrap(App)).then(() => {
  fs.writeFileSync("results.json", JSON.stringify({ listening: true }));
  setTimeout(() => process.exit(0), 200);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

interface Holder {
  process: ChildProcess;
  port: number;
}

/** Start a process that listens on a port of its own choosing. */
function holdAPort(): Promise<Holder> {
  const holder = spawn(
    process.execPath,
    [
      "-e",
      "const s = require('node:http').createServer((q, r) => r.end('held')).listen(0, () => console.log(s.address().port));",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  return within(
    holder,
    30_000,
    new Promise((resolve, reject) => {
      holder.once("error", reject);
      holder.stdout!.once("data", (chunk: Buffer) =>
        resolve({ process: holder, port: Number(String(chunk).trim()) }),
      );
    }),
  );
}

/** What the holder answers now, or `undefined` when it is gone. */
async function ask(port: number): Promise<string | undefined> {
  try {
    return await (await fetch(`http://127.0.0.1:${port}/`)).text();
  } catch {
    return undefined;
  }
}

function start(port: number, env: Record<string, string>): ApplicationResult {
  return runApplication({
    files,
    command: ["main.cjs"],
    env: { PORT: String(port), NO_COLOR: "1", ...env },
  });
}

describe.each([
  ["production", { NODE_ENV: "production" }],
  ["staging", { NODE_ENV: "staging" }],
  ["test", { NODE_ENV: "test" }],
  ["staging, by listen() alone", { NODE_ENV: "staging", START: "listen" }],
])("in %s, with the port held by another process", (_name, env) => {
  let holder: Holder;
  let run: ApplicationResult;
  let answerAfter: string | undefined;

  beforeAll(async () => {
    holder = await holdAPort();
    run = start(holder.port, env);
    answerAfter = await ask(holder.port);
  }, 120_000);

  afterAll(() => {
    holder.process.kill();
  });

  it("leaves the other process running", () => {
    expect(answerAfter).toBe("held");
    expect(holder.process.exitCode).toBeNull();
  });

  it("does not start, and exits with a failure status", () => {
    expect(run.results).toBeUndefined();
    expect(run.status).not.toBe(0);
  });

  it("says which process holds the port, why it was not stopped, and what to do", () => {
    const output = run.stdout + run.stderr;

    expect(output).toContain(`Port ${holder.port} is in use by process ${holder.process.pid}.`);
    expect(output).toContain(
      "outside development the framework does not stop another process to take its port",
    );
    expect(output).toContain(
      `start on another port: change PORT in .env, or set it in the shell when no .env file has it, for example PORT=${holder.port + 1}`,
    );
    expect(output).toContain("EXP4001");
  });
});

describe("in development, with the port held by another process", () => {
  let holder: Holder;
  let run: ApplicationResult;
  let answerAfter: string | undefined;

  beforeAll(async () => {
    holder = await holdAPort();
    run = start(holder.port, { NODE_ENV: "development" });
    answerAfter = await ask(holder.port);
  }, 120_000);

  afterAll(() => {
    holder.process.kill();
  });

  it("takes the port and starts", () => {
    expect(run.results).toEqual({ listening: true });
    expect(run.status).toBe(0);
  });

  it("has stopped the process that held it", () => {
    expect(answerAfter).toBeUndefined();
  });
});
