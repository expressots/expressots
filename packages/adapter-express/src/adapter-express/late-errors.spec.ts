// A dependency that fails after its caller had an answer: the error is logged
// once, and the application goes on. The application is a process of its own,
// as an error that nobody catches ends one.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

const application = `
import { writeFileSync } from "node:fs";
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, Container, CreateModule, inject, injectable, multiInject } from "@expressots/core";

const failLater = (message: string, ms: number) => () =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms));

@injectable()
class Users {
  constructor(@inject("db") readonly db: unknown, @inject("mail") readonly mail: unknown) {}
}
@injectable()
class Reports {
  constructor(@multiInject("part") readonly parts: unknown) {}
}

const container = new Container();
container.bind("db").toDynamicValue(failLater("db is down", 1));
container.bind("mail").toDynamicValue(failLater("mail is down", 10));
container.bind("part").toDynamicValue(failLater("part 1 is down", 1));
container.bind("part").toDynamicValue(failLater("part 2 is down", 10));
container.bind("users").to(Users);
container.bind("reports").to(Reports);
container.bind("pool").toDynamicValue(() => ({})).inSingletonScope()
  .onDeactivation(failLater("pool does not close", 1));

@controller("/")
class HomeController {
  @Get("/alive") alive() { return "alive"; }
  @Get("/get") one() { return container.get("db"); }
  @Get("/get-all") all() { return container.getAll("part"); }
  @Get("/multi-inject") multi() { return container.get("reports"); }
  @Get("/unbind") unbind() { container.get("pool"); container.unbind("pool"); }
  @Get("/both") both() { return container.getAsync("users"); }
  @Get("/both-parts") bothParts() { return container.getAsync("reports"); }
}
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HomeController])]);
  globalConfiguration() {}
}
bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const get = (path: string) => fetch("http://127.0.0.1:" + port + path);
  const answers: Record<string, unknown> = {};
  for (const path of ["/get", "/get-all", "/multi-inject", "/unbind", "/both", "/both-parts"]) {
    console.error("request " + path);
    const { status } = await get(path);
    await new Promise((resolve) => setTimeout(resolve, 60));
    answers[path] = [status, await (await get("/alive")).text()];
  }
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

const SYNC = "An asynchronous dependency failed after it was asked for synchronously";
const LATE = "A dependency failed after another one had failed already";
const REMOVED = "An asynchronous deactivation failed after a synchronous removal";

it.each(["development", "production"])(
  "logs each error that comes late, and goes on, with NODE_ENV %s",
  (environment) => {
    const run = runApplication({
      files,
      command: ["main.cjs"],
      env: { PORT: "0", NODE_ENV: environment, EXPRESSOTS_LOG: "json" },
    });

    const alive = [500, "alive"];
    expect(run.results).toEqual({
      "/get": alive,
      "/get-all": alive,
      "/multi-inject": alive,
      "/unbind": alive,
      "/both": alive,
      "/both-parts": alive,
    });
    const log = run.stderr;
    /** What was logged as late between this request and the next one. */
    const late = (path: string): Array<string> =>
      log
        .split(`request ${path}\n`)[1]
        .split(/^request /m)[0]
        .split("\n")
        .filter((line) => [SYNC, LATE, REMOVED].some((what) => line.includes(what)));

    expect(late("/get")).toEqual([expect.stringMatching(`${SYNC}.*db is down`)]);
    for (const path of ["/get-all", "/multi-inject"]) {
      expect(late(path)[0]).toMatch(new RegExp(`${SYNC}.*part 1 is down`));
    }
    expect(late("/get-all")[1]).toMatch(new RegExp(`${SYNC}.*part 2 is down`));
    expect(late("/multi-inject")[1]).toMatch(new RegExp(`${LATE}.*part 2 is down`));
    expect(late("/unbind")).toEqual([expect.stringMatching(`${REMOVED}.*pool does not close`)]);
    // The caller has the first of the two errors.
    expect(late("/both")).toEqual([expect.stringMatching(`${LATE}.*mail is down`)]);
    expect(late("/both-parts")).toEqual([expect.stringMatching(`${LATE}.*part 2 is down`)]);
  },
  90_000,
);
