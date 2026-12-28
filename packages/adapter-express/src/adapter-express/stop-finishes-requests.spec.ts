// A stop finishes the requests in progress, as v5's serve() does, with the
// same limit and the same way to set it. Signals and exit codes need a process
// of their own: they are at the end.

import "reflect-metadata";
import { CreateModule, Logger } from "@expressots/core";
import * as http from "node:http";
import * as net from "node:net";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { controller, Get, response } from "./express-utils/decorators";

const BIG = 30 * 1024 * 1024;
const events: Array<string> = [];
let finish: () => void = () => undefined;
let arrived: Promise<void>;
let hasArrived: () => void;

@controller("/")
class HomeController {
  @Get("/") home(): object {
    return { ok: true };
  }
  @Get("/slow") async slow(@response() res: http.ServerResponse): Promise<void> {
    hasArrived();
    await new Promise<void>((resolve) => (finish = resolve));
    res.once("finish", () => events.push("answered"));
    if (!res.destroyed) res.end("slow");
  }
  @Get("/big") big(@response() res: http.ServerResponse): void {
    res.end(Buffer.alloc(BIG, 97));
  }
  @Get("/stream") stream(@response() res: http.ServerResponse): Promise<void> {
    res.write("one");
    hasArrived();
    return new Promise(() => undefined);
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([HomeController])], { controllers: "listed" });
  }
  protected async serverShutdown(): Promise<void> {
    events.push("serverShutdown");
  }
}

let app: AppExpress;
beforeEach(() => {
  events.length = 0;
  arrived = new Promise((resolve) => (hasArrived = resolve));
  jest.spyOn(process.stdout, "write").mockImplementation(() => true);
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  jest.useRealTimers();
  finish();
  await app?.stop();
  jest.restoreAllMocks();
});

const ask = (port: number, path: string, agent?: http.Agent): Promise<string> =>
  new Promise((resolve) => {
    http
      .get({ port, path, agent }, (res) => {
        let body = "";
        res.on("data", (part) => (body += part));
        res.on("end", () => resolve(`${res.statusCode} ${body} ${res.headers.connection}`));
        res.on("error", (error: NodeJS.ErrnoException) => resolve(`${body} ${error.code}`));
      })
      .on("error", (error: NodeJS.ErrnoException) => resolve(`${error.code}`));
  });

it("answers the running request, takes no new one, then runs the hooks", async () => {
  app = await new App().listen(0).then((server) => server as unknown as AppExpress);
  const port = await app.getPort();
  const slow = ask(port, "/slow");
  await arrived;
  const stopped = app.stop();
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(await ask(port, "/")).toBe("ECONNREFUSED");
  expect(events).toEqual([]);
  finish();
  const [answer] = await Promise.all([slow, stopped]);
  // The order on the server: the client may read the answer after the hooks ran.
  expect(events).toEqual(["answered", "serverShutdown"]);
  expect(answer).toBe("200 slow keep-alive");
});

it("does not wait for idle connections, nor for one that never sent anything", async () => {
  app = new App();
  await app.listen(0);
  const port = await app.getPort();
  const agent = new http.Agent({ keepAlive: true });
  expect(await ask(port, "/", agent)).toContain("200");
  const silent = net.connect(port);
  await new Promise((resolve) => silent.once("connect", resolve));
  const begun = performance.now();
  await app.stop();
  expect(performance.now() - begun).toBeLessThan(2000);
  agent.destroy();
  silent.destroy();
});

it("cuts off what is still open after shutdown.timeout, says so, and runs the hooks", async () => {
  app = new App();
  await app.listen(0, undefined, { shutdown: { timeout: 200 } });
  const stream = ask(await app.getPort(), "/stream");
  await arrived;
  await app.stop();
  expect(await stream).toBe("one ECONNRESET");
  expect(events).toEqual(["serverShutdown"]);
  expect((Logger.prototype.warn as jest.Mock).mock.calls.flat().join()).toContain(
    "Requests were still in progress after 160 ms and were cut off: the rest of the 200 ms",
  );
});

it("has one time limit for the requests and the hooks together", async () => {
  // The time is the test's own, so a busy machine cannot stretch it. The
  // requests are real: what waits for them looks at this clock every 50 ms.
  jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
  let hookRuns: () => void;
  const hook = new Promise<void>((resolve) => (hookRuns = resolve));
  class Hangs extends App {
    protected async serverShutdown(): Promise<void> {
      hookRuns();
      await new Promise(() => undefined);
    }
  }
  jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  app = new Hangs();
  await app.listen(0, undefined, { shutdown: { timeout: 1000 } });
  const stream = ask(await app.getPort(), "/stream");
  await arrived;
  let ended = false;
  const stopped = app.stop().then(() => (ended = true));
  // The requests have 800 ms of the 1000, and the hook what is left.
  await jest.advanceTimersByTimeAsync(800);
  await Promise.all([hook, stream]);
  await jest.advanceTimersByTimeAsync(199);
  expect(ended).toBe(false);
  await jest.advanceTimersByTimeAsync(1);
  expect(ended).toBe(true);
  await stopped;
});

it("lets a slow client read an answer that has ended", async () => {
  app = new App();
  await app.listen(0);
  const client = net.connect(await app.getPort());
  let read = 0;
  const closed = new Promise((resolve) => client.once("close", resolve));
  client.on("error", () => undefined);
  client.write("GET /big HTTP/1.1\r\nHost: a\r\n\r\n");
  await new Promise((resolve) => client.once("readable", resolve));
  const stopped = app.stop();
  // Longer than the pause between two looks at the connections.
  await new Promise((resolve) => setTimeout(resolve, 200));
  client.on("data", (part) => (read += part.length));
  await Promise.all([closed, stopped]);
  expect(read).toBeGreaterThan(BIG);
});

it("does not wait for an upgraded connection", async () => {
  app = new App();
  await app.listen(0);
  const server = await app.getHttpServer();
  server.on("upgrade", (_req, socket) => {
    socket.on("error", () => undefined);
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n");
  });
  const client = net.connect(await app.getPort());
  client.write("GET / HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n");
  await new Promise((resolve) => client.once("data", resolve));
  const closed = new Promise((resolve) => client.once("close", resolve));
  client.on("error", () => undefined);
  const begun = performance.now();
  await app.stop();
  await closed;
  expect(performance.now() - begun).toBeLessThan(2000);
});

it.each([{ timeout: -1 }, { timeout: "5s" }, { timeout: Infinity }, true, 5000])(
  "refuses shutdown: %j when the application starts",
  async (shutdown) => {
    app = new App();
    await expect(app.listen(0, undefined, { shutdown } as never)).rejects.toMatchObject({
      code: "EXP4006",
    });
  },
);

it("shutdown: false leaves the signals to the application", async () => {
  const before = process.listenerCount("SIGTERM");
  app = new App();
  await app.listen(0, undefined, { shutdown: false });
  expect(process.listenerCount("SIGTERM")).toBe(before);
});

describe("in a process of its own", () => {
  const run = (hooks: string, start: string) =>
    runApplication({
      files: {
        "main.cjs": compileApplication(
          `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule, provideSingleton } from "@expressots/core";
const never = () => new Promise<void>(() => undefined);
@provideSingleton(Database)
class Database { ${hooks} }
@controller("/") class Home { constructor(readonly db: Database) {} @Get("/") home() { return "ok"; } }
class App extends AppExpress {
  modules = this.configContainer([CreateModule([Home])]);
  async serverShutdown() { console.log("serverShutdown"); }
}
// Windows has no signals: process.kill() ends the process there.
const signal = (name) => process.platform === "win32" ? process.emit(name, name) : process.kill(process.pid, name);
${start}`,
          ts.ModuleKind.CommonJS,
        ),
      },
      command: ["main.cjs"],
      env: { NO_COLOR: "1", NODE_ENV: "production" },
    });

  it.each(["new App().getRequestListener();", "bootstrap(App, { port: 0 });"])(
    "ends with 1 and names the provider whose bootstrap() never ends: %s",
    (start) => {
      const { status, stdout, stderr } = run("bootstrap() { return never(); }", start);
      expect(stdout + stderr).toContain("bootstrap() of Database did not finish");
      expect(status).toBe(1);
    },
    90_000,
  );

  it("ends with 1 and names the provider whose shutdown() never ends, and runs serverShutdown()", () => {
    const { status, stdout, stderr } = run(
      "shutdown() { return never(); }",
      `bootstrap(App, { port: 0, shutdown: { timeout: 3000 } }).then(() => signal("SIGTERM"));`,
    );
    expect(stdout + stderr).toContain("shutdown() of Database had not ended after 2");
    expect(stdout).toContain("serverShutdown");
    expect(status).toBe(1);
  }, 90_000);

  it("a second signal ends the process at once, also after the start", () => {
    const { status, stdout } = run(
      `shutdown() { console.log("shutdown"); return never(); }`,
      `bootstrap(App, { port: 0 }).then(() => {
         signal("SIGTERM");
         setImmediate(() => signal("SIGTERM")); // an echo, as npm sends one
         setTimeout(() => signal("SIGINT"), 500);
       });`,
    );
    expect(stdout).toContain("shutdown");
    expect(stdout).not.toContain("serverShutdown");
    expect(status).toBe(130);
  }, 90_000);

  it("a signal during bootstrap() opens no port, runs the hooks and ends with 0", () => {
    const { status, stdout } = run(
      `async bootstrap() { signal("SIGTERM"); await new Promise((next) => setTimeout(next, 300)); }
       shutdown() { console.log("shutdown"); }`,
      `bootstrap(App, { port: 0 }).then(() => console.log("started"));`,
    );
    expect(stdout).toMatch(/still starting[^]*shutdown[^]*serverShutdown/);
    expect(stdout).not.toMatch(/started\n|Port:/);
    expect(status).toBe(0);
  }, 90_000);
});
