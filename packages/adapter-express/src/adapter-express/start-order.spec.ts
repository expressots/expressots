// What the texts say about the start: listen() opens the port before the
// providers are ready, getRequestListener() before it makes them ready first,
// and a provider the start waits for is named.

import "reflect-metadata";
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
/** As the README writes it. */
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

it("listen() answers requests while a provider still starts", async () => {
  connect = async () => {
    const answer = await fetch(`http://127.0.0.1:${await app.getPort()}/`);
    seen.push(`answered ${answer.status}`);
  };
  app = new App();
  await app.listen(0);
  expect(seen).toEqual(["server", "bootstrap", "answered 200", "ready"]);
});

it("getRequestListener() before it has every provider ready when the port opens", async () => {
  connect = async () => undefined;
  app = new ReadyFirst();
  const server = await (await app.listen(0)).getHttpServer();
  expect(server.listening).toBe(true);
  expect(seen).toEqual(["no server", "bootstrap", "ready", "open the port"]);
});

it("follows NODE_ENV=test with getRequestListener() first, and not with listen() alone", async () => {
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
  expect(development).toEqual([true, true, true, false, false, false]);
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
