// What createTestApp() leaves open when a start fails. An application runs in
// a process of its own that nobody ends: it has to end by itself.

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
  async postServerInitialization() { server = await this.getHttpServer(); }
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
  // The provider waits for an answer of its own server, over a connection that
  // is kept alive: closing the server alone would wait for that connection.
  const provider = `
  async bootstrap() {
    const agent = new http.Agent({ keepAlive: true });
    const { port } = server!.address() as { port: number };
    await new Promise<void>((resolve) =>
      http.get({ port, path: "/hello", agent }, (res) => res.resume().on("end", resolve)));
    throw boom;
  }
  shutdown() { events.push("shutdown"); }`;

  it("closes the server, passes on the error, and lets the process end", () => {
    const { status, results } = run({
      provider,
      test: `
  process.env.KEPT = "before";
  const error = await createTestApp(App, { env: { KEPT: "changed" } }).catch((error) => error);
  save({ same: error === boom, listening: server!.listening, events, kept: process.env.KEPT });`,
    });

    expect(results).toEqual({ same: true, listening: false, events: [], kept: "before" });
    expect(status).toBe(0);
  }, 90_000);
});
