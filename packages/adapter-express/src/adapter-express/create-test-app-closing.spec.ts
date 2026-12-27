// What createTestApp() leaves open: when a start fails, and after `cleanup()`,
// which shuts the application down unless `shutdown: false` is set. An application runs in a process of its own that
// nobody ends: it has to end by itself, or its status is null.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

/** Run `test` against an application whose provider has these hooks. */
function run(parts: { provider?: string; app?: string; test: string }): ApplicationResult {
  const source = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { CreateModule, inject, provideSingleton } from "@expressots/core";
import { createTestApp } from "@expressots/core/testing";
import * as fs from "node:fs";
import * as http from "node:http";

const events: Array<string> = [];
const signals = ["SIGTERM", "SIGINT", "SIGHUP", "SIGQUIT", "SIGBREAK", "SIGUSR2", "exit"];
const listeners = () => signals.reduce((sum, name) => sum + process.listenerCount(name), 0);
const boom = new Error("no database");
let server: http.Server | undefined;

@provideSingleton(Database)
class Database {
  ${parts.provider ?? ""}
}

@controller("/hello")
class HelloController {
  constructor(@inject(Database) private readonly database: Database) {}
  @Get("/") hello() { return { ok: true, database: this.database !== undefined }; }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HelloController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization(): Promise<void> { server = await this.getHttpServer(); }
  ${parts.app ?? ""}
}

const save = (results: object) => fs.writeFileSync("results.json", JSON.stringify(results));

(async () => {
  ${parts.test}
})().catch((error) => { console.error(error); process.exitCode = 1; });
`;
  return runApplication({
    files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
    command: ["main.cjs"],
    env: { NO_COLOR: "1" },
  });
}

describe("a start that fails", () => {
  // It waits for an answer of its own server, over a connection that is kept
  // alive: closing the server alone would wait for that connection.
  const provider = `shutdown() { events.push("shutdown"); }`;
  const app = `
  async postServerInitialization() {
    server = await this.getHttpServer();
    const agent = new http.Agent({ keepAlive: true });
    const { port } = server!.address() as { port: number };
    await new Promise<void>((resolve) =>
      http.get({ port, path: "/hello", agent }, (res) => res.resume().on("end", resolve)));
    throw boom;
  }`;

  it("shuts down, passes on the error, and lets the process end", () => {
    const { status, results } = run({
      provider,
      app,
      test: `
  process.env.KEPT = "before";
  const error = await createTestApp(App, { env: { KEPT: "changed" } }).catch((error) => error);
  save({ same: error === boom, listening: server!.listening, events, kept: process.env.KEPT });`,
    });

    expect(results).toEqual({ same: true, listening: false, events: ["shutdown"], kept: "before" });
    expect(status).toBe(0);
  }, 90_000);

  it("shuts down what had started, with `shutdown: true`", () => {
    const { status, results } = run({
      provider: `
  private timer?: NodeJS.Timeout;
  bootstrap() { this.timer = setInterval(() => undefined, 1000); throw boom; }
  shutdown() { events.push("shutdown " + process.env.KEPT); clearInterval(this.timer); }`,
      app: `serverShutdown() { events.push("serverShutdown"); }`,
      test: `
  const before = listeners();
  const error = await createTestApp(App, { shutdown: true, env: { KEPT: "set" } }).catch((error) => error);
  save({ same: error === boom, listening: server?.listening ?? false, events, left: listeners() - before });`,
    });

    expect(results).toEqual({
      same: true,
      listening: false,
      events: ["shutdown set", "serverShutdown"],
      left: 0,
    });
    expect(status).toBe(0);
  }, 90_000);

  it("keeps its error when the shutdown fails too", () => {
    const { status, stderr, results } = run({
      provider: `bootstrap() { throw boom; }`,
      app: `serverShutdown() { throw new Error("nothing to close"); }`,
      test: `
  const error = await createTestApp(App, { shutdown: true }).catch((error) => error);
  save({ same: error === boom, listening: server?.listening ?? false });`,
    });

    expect(results).toEqual({ same: true, listening: false });
    expect(stderr).toContain("nothing to close");
    expect(status).toBe(0);
  }, 90_000);
});

describe("cleanup()", () => {
  // Two handles that keep a process running: a timer and a socket.
  const provider = `
  private timer?: NodeJS.Timeout;
  private socket = http.createServer();
  async bootstrap() {
    this.timer = setInterval(() => undefined, 1000);
    await new Promise<void>((resolve) => this.socket.listen(0, resolve));
  }
  async shutdown() {
    events.push("shutdown " + process.env.KEPT);
    clearInterval(this.timer);
    await new Promise((resolve) => this.socket.close(resolve));
  }`;

  it("closes what the providers opened, once, with `shutdown: true`", () => {
    const { status, results } = run({
      provider,
      app: `async serverShutdown() { events.push("serverShutdown"); }`,
      test: `
  const before = listeners();
  const { request, cleanup, app } = await createTestApp(App, { shutdown: true, env: { KEPT: "set" } });
  await request.get("/hello").expectStatus(200).execute();
  await Promise.all([cleanup(), cleanup()]);
  process.env.KEPT = "of the next application";
  await cleanup();
  await app.close();
  save({ events, listening: server!.listening, left: listeners() - before, kept: process.env.KEPT });`,
    });

    expect(results).toEqual({
      events: ["shutdown set", "serverShutdown"],
      listening: false,
      left: 0,
      kept: "of the next application",
    });
    expect(status).toBe(0);
  }, 90_000);

  it("closes the server alone with `shutdown: false`", () => {
    const { status, results } = run({
      provider,
      app: `async serverShutdown() { events.push("serverShutdown"); }`,
      test: `
  const { cleanup, container } = await createTestApp(App, { shutdown: false });
  await cleanup();
  save({ events: [...events], listening: server!.listening });
  await container.get(Database).shutdown();`,
    });

    expect(results).toEqual({ events: [], listening: false });
    expect(status).toBe(0);
  }, 90_000);

  it("names a provider whose shutdown() fails, and closes the rest", () => {
    const { status, stdout, stderr, results } = run({
      provider: `
  bootstrap() {}
  async shutdown() { throw new Error("pool is gone"); }`,
      app: `
  async serverShutdown() { events.push("serverShutdown"); }`,
      test: `
  const { cleanup } = await createTestApp(App, { shutdown: true });
  await cleanup();
  save({ events, listening: server!.listening });`,
    });

    expect(stdout + stderr).toContain("Shutdown failed for Database: pool is gone");
    expect(results).toEqual({ events: ["serverShutdown"], listening: false });
    expect(status).toBe(0);
  }, 90_000);

  it("closes the server when serverShutdown() fails, and rejects with its error", () => {
    const { status, results } = run({
      app: `async serverShutdown() { throw boom; }`,
      test: `
  const before = listeners();
  const { cleanup } = await createTestApp(App, { shutdown: true });
  const error = await cleanup().catch((error) => error);
  save({ same: error === boom, listening: server!.listening, left: listeners() - before });`,
    });

    expect(results).toEqual({ same: true, listening: false, left: 0 });
    expect(status).toBe(0);
  }, 90_000);

  it("leaves no signal handlers to pile up over many applications", () => {
    const { status, stderr, results } = run({
      provider,
      test: `
  const before = listeners();
  for (let i = 0; i < 12; i++) {
    const { cleanup } = await createTestApp(App, { shutdown: true });
    await cleanup();
  }
  save({ shutdowns: events.length, left: listeners() - before });`,
    });

    expect(results).toEqual({ shutdowns: 12, left: 0 });
    expect(stderr).not.toContain("MaxListenersExceededWarning");
    expect(status).toBe(0);
  }, 90_000);

  it("refuses the option before the start when the application has no stop()", () => {
    const { status, results } = run({
      app: `stop = undefined as never;`,
      test: `
  const error = await createTestApp(App, { shutdown: true }).catch((error) => error);
  save({ message: error.message, started: server !== undefined });`,
    });

    expect(results).toEqual({
      message: expect.stringContaining("or let its class extend AppExpress, which has stop()"),
      started: false,
    });
    expect(status).toBe(0);
  }, 90_000);
});
