// The order of a start: the providers' bootstrap(), then the port, then
// postServerInitialization(). A provider the start waits for is named.

import "reflect-metadata";
import * as net from "node:net";
import { CreateModule, Logger, provideSingleton } from "@expressots/core";
import { createTestApp } from "@expressots/core/testing";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";

const seen: Array<string> = [];
let connect: () => Promise<void>;

@provideSingleton(Database)
class Database {
  async bootstrap(): Promise<void> {
    seen.push("bootstrap");
    await connect();
    seen.push("ready");
  }
}

@controller("/")
class HomeController {
  constructor(private readonly database: Database) {}
  @Get("/") home(): unknown {
    return { connected: !!this.database };
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([HomeController])], { controllers: "listed" });
  }
  protected async postServerInitialization(): Promise<void> {
    const server = await this.getHttpServer().catch(() => undefined);
    seen.push(server?.listening ? "server" : "no server");
  }
}
/** What applications did before 5.0 to have their providers ready first. */
class ReadyFirst extends App {
  async listen(...args: Parameters<AppExpress["listen"]>) {
    await this.getRequestListener();
    seen.push("open the port");
    return super.listen(...args);
  }
}

let app: AppExpress;
beforeEach(() => {
  seen.length = 0;
  jest.spyOn(process.stdout, "write").mockImplementation(() => true);
  jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  await app.stop();
  jest.restoreAllMocks();
});

it("listen() opens the port once every provider is ready", async () => {
  connect = async () => {
    await expect(app.getHttpServer()).rejects.toThrow();
  };
  app = new App();
  await app.listen(0);
  expect(seen).toEqual(["bootstrap", "ready", "server"]);
});

it("names the place for a call to the application itself, which bootstrap() is not", async () => {
  const errors = (Logger.prototype.error as jest.Mock).mock.calls;
  const free = net.createServer();
  await new Promise<void>((resolve) => free.listen(0, resolve));
  const { port } = free.address() as net.AddressInfo;
  await new Promise((resolve) => free.close(resolve));
  connect = async () => void (await fetch(`http://127.0.0.1:${port}/`));
  app = new App();
  await expect(app.listen(port)).rejects.toThrow("fetch failed");
  expect(errors.flat().join()).toMatch(
    new RegExp(`called port ${port}, this application's own.*postServerInitialization\\(\\)`),
  );
  expect(seen).toEqual(["bootstrap"]);
});

it("closes the port when postServerInitialization() fails", async () => {
  connect = async () => undefined;
  let port = 0;
  class FailsLate extends App {
    protected async postServerInitialization(): Promise<void> {
      port = await this.getPort();
      throw new Error("no queue");
    }
  }
  app = new FailsLate();
  const signals = process.listenerCount("SIGTERM");
  await expect(app.listen(0)).rejects.toThrow("no queue");
  await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow("fetch failed");
  expect(process.listenerCount("SIGTERM")).toBe(signals);
});

it.each([
  ["listen", "a taken port", "Port"],
  ["listen", "a failing provider", "no database"],
])("%s() runs no later step after %s", async (_how, what, message) => {
  const holder = net.createServer();
  await new Promise<void>((resolve) => holder.listen(0, resolve));
  const taken = what === "a taken port";
  connect = async () => {
    throw new Error("no database");
  };
  app = new App();
  const port = taken ? (holder.address() as net.AddressInfo).port : 0;
  await expect(app.listen(port)).rejects.toThrow(message);
  expect(seen).toEqual(taken ? [] : ["bootstrap"]);
  await new Promise((resolve) => holder.close(resolve));
});

it("getRequestListener() before it has every provider ready when the port opens", async () => {
  connect = async () => undefined;
  app = new ReadyFirst();
  const server = await (await app.listen(0)).getHttpServer();
  expect(server.listening).toBe(true);
  expect(seen).toEqual(["bootstrap", "ready", "no server", "open the port"]);
});

it("follows NODE_ENV=test, however it is started", async () => {
  connect = async () => undefined;
  const development: Array<boolean> = [];
  for (const Class of [App, ReadyFirst]) {
    class Asked extends Class {
      protected async configureServices(): Promise<void> {
        development.push(await this.isDevelopment());
      }
    }
    const { cleanup } = await createTestApp(Asked, { autoCleanup: false });
    await cleanup();
    // Without createTestApp() it is the same: Jest sets NODE_ENV=test.
    app = new Asked();
    await app.listen(0);
    development.push(await app.isDevelopment());
    await app.stop();
  }
  expect(process.env.NODE_ENV).toBe("test");
  expect(development).toEqual([false, false, false, false, false, false]);
});

it.each(["listen", "getRequestListener"] as const)(
  "%s() names a provider it has waited for 10 seconds",
  async (start) => {
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    let connected!: () => void;
    const reached = new Promise<void>((resolve) => {
      connect = () => {
        resolve();
        return new Promise((next) => (connected = next));
      };
    });
    // Only the timer it is about: the start itself runs on the real clock.
    const set = jest.spyOn(global, "setTimeout");
    app = new App();
    const started = start === "listen" ? app.listen(0) : app.getRequestListener();
    await reached;
    await Promise.resolve();
    const index = set.mock.calls.findIndex(([, ms]) => ms === 10_000);
    const timer = set.mock.results[index].value as NodeJS.Timeout;
    expect(timer.hasRef()).toBe(false);

    (set.mock.calls[index][0] as () => void)();
    const lines = warn.mock.calls.map(([line]) => line).filter((line) => /waits for/.test(line));
    expect(lines).toEqual([expect.stringMatching(/^The start waits for Database: /)]);

    const clear = jest.spyOn(global, "clearTimeout");
    connected();
    await started;
    expect(clear).toHaveBeenCalledWith(timer);
  },
);
