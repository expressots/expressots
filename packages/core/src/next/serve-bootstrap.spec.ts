// A provider whose bootstrap() fails under serve() from @expressots/micro/node,
// which reads from a real createApp() which provider the start is at.

import { serve } from "@expressots/micro/node";
import {
  GET,
  controller,
  createApp,
  createModule,
  inject,
  provideSingleton,
} from "./index";

type App = ReturnType<typeof createApp>;
let started: Array<string> = [];

@provideSingleton()
class Settings {
  bootstrap(): void {
    started.push("Settings");
  }
}

const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), {
  code: "ECONNREFUSED",
});

@provideSingleton()
class Db {
  settings = inject(Settings);
  async bootstrap(): Promise<void> {
    if (started.push("Db") < 4) throw refused;
  }
}

@controller("/")
class Home {
  db = inject(Db);
  @GET("/") read(): string {
    return "ok";
  }
}

describe("a bootstrap() that fails under serve()", () => {
  beforeEach(() => {
    started = [];
    jest.spyOn(console, "info").mockImplementation();
    jest.spyOn(console, "error").mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it("is named, and its error is the cause", async () => {
    const app = createApp([createModule([Home, Db, Settings])]);
    const error = await serve(app, { port: 0, studio: false }).then(
      () => undefined,
      (reason: unknown) => reason as Error & { code: string },
    );
    expect(error?.message).toContain(
      "Db.bootstrap() failed: connect ECONNREFUSED 127.0.0.1:1.",
    );
    expect(error?.code).toBe("EXP4003");
    expect(error?.cause).toBe(refused);
    expect(started).toEqual(["Settings", "Db"]);
    expect(
      process.listeners("beforeExit").map((one) => one.name),
    ).not.toContain("onIdle");
  });

  it.each([
    [
      "the exported handler",
      (app: App) => app.handler(new Request("http://a/")),
    ],
    ["start()", (app: App) => app.start().catch(() => undefined)],
  ])("is EXP4003 too when %s ran before serve()", async (_name, before) => {
    const app = createApp([createModule([Home, Db, Settings])]);
    await before(app);
    const error = await serve(app, { port: 0, studio: false }).then(
      () => undefined,
      (reason: unknown) => reason as Error & { code: string },
    );
    expect(error?.code).toBe("EXP4003");
    expect(error?.message).toContain("connect ECONNREFUSED 127.0.0.1:1.");
    expect(error?.cause).toBe(refused);
    expect(started).toEqual(["Settings", "Db"]);
  });

  it("leaves a start that works as it was", async () => {
    started = ["", "", ""];
    const app = createApp([createModule([Home, Db, Settings])]);
    const server = await serve(app, { port: 0, studio: false });
    expect(started.slice(3)).toEqual(["Settings", "Db"]);
    await new Promise((resolve) => server.close(resolve));
  });
});
