// A dependency that fails after the request was answered is logged once, and
// the application goes on. Jest handles rejections itself, so each application
// runs in its own process, against the built packages.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import {
  Container, CreateModule, inject, injectable, multiInject, postConstruct, provide,
} from "@expressots/core";
import * as fs from "node:fs";

let failing = false;
const failLater = (message: string): Promise<never> =>
  new Promise((_, reject) => setTimeout(() => reject(new Error(message)), 20));

@provide(Queue)
class Queue {
  @postConstruct() connect() { if (failing) return failLater("late failure"); }
}
@provide(Settings)
class Settings {
  constructor() { if (failing) throw new Error("no settings"); }
}
@provide(Report)
class Report {
  constructor(@inject(Queue) readonly queue: Queue, @inject(Settings) readonly settings: Settings) {}
}
@injectable()
class Channels {
  constructor(@multiInject("channel") readonly all: Array<unknown>) {}
}

let container: Container;

@controller("/report")
class ReportController {
  @Get("/") async get() { await container.getAsync(Report); return "ok"; }
}
@controller("/channels")
class ChannelsController {
  @Get("/") async get() { await container.getAsync(Channels); return "ok"; }
}
@controller("/queue")
class QueueController {
  constructor(@inject(Queue) readonly queue: Queue) {}
  @Get("/") get() { return "ok"; }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([
    CreateModule([ReportController, ChannelsController, QueueController]),
  ]);
  globalConfiguration() {}
  configureServices() {
    container = this.modules.Container;
    container.bind(Channels).toSelf();
    container.bind("channel").to(Queue);
    container.bind("channel").to(Settings);
  }
}

(async () => {
  const app = new App();
  await app.listen(0);
  const answers: Array<unknown> = [];
  for (const fails of [false, true, false]) {
    failing = fails;
    const answer = await fetch("http://127.0.0.1:" + (await app.getPort()) + process.env.ROUTE);
    answers.push([answer.status, await answer.text()]);
    fs.writeFileSync("results.json", JSON.stringify(answers));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  process.exit(0);
})();
`;

const main = compileApplication(application, ts.ModuleKind.CommonJS);

describe("a dependency that fails after the answer", () => {
  it.each([
    ["getAsync() in a handler", "/report", "no settings"],
    ["@multiInject()", "/channels", "no settings"],
    ["a controller created synchronously", "/queue", "asynchronous dependencies"],
  ])("is logged once: %s", (_name, ROUTE, first) => {
    const { results, status, stdout, stderr } = runApplication({
      files: { "main.cjs": main },
      command: ["main.cjs"],
      env: { NODE_ENV: "development", NO_COLOR: "1", ROUTE },
    });

    expect(results).toEqual([
      [200, "ok"],
      [500, expect.stringContaining(first)],
      [200, "ok"],
    ]);
    expect(`${stdout}${stderr}`.match(/Message: .*late failure/g)).toHaveLength(1);
    expect(status).toBe(0);
  });
});
