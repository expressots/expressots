// What a client gets for a body that the body parser refuses, with
// setErrorHandler() and with exception filters, both without problemJson.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { writeFileSync } from "node:fs";
import { AppExpress, body, controller, Post } from "@expressots/adapter-express";
import { AppError, bootstrap, CreateModule } from "@expressots/core";

@controller("/orders")
class OrdersController {
  @Post("/") add(@body() sent: unknown) { return { sent }; }
  @Post("/upstream") upstream() {
    throw Object.assign(new Error("s3cret"), { status: 404 });
  }
  @Post("/of/:id") of() { return {}; }
  @Post("/known") known() { throw new AppError("Closed", 409); }
}
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([OrdersController])]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse({ json: { limit: "100b" } });
    this.Middleware.setErrorHandler({
      enableExceptionFilters: process.env.APP_FILTERS === "on",
      container: this.container,
    } as any);
  }
}
bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const answers: Record<string, unknown> = {};
  for (const [name, path, body, type] of [
    ["valid", "", '{"a":1}'],
    ["broken", "", '{"card": 4111 oops'],
    ["too large", "", JSON.stringify("x".repeat(200))],
    ["charset", "", "{}", "application/json; charset=x-none"],
    ["path", "/of/%zz", "{}"],
    ["upstream", "/upstream", "{}"],
    ["known", "/known", "{}"],
  ]) {
    const response = await fetch("http://127.0.0.1:" + port + "/orders" + path, {
      method: "POST",
      headers: { "content-type": type ?? "application/json" },
      body,
    });
    answers[name] = { status: response.status, body: await response.json() };
  }
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

const start = (environment: string | undefined, filters: "on" | "off"): ApplicationResult =>
  runApplication({
    files,
    command: ["main.cjs"],
    // A variable without a value is left out of the process's environment.
    env: { PORT: "0", NODE_ENV: environment as string, APP_FILTERS: filters },
  });

const BROKEN =
  "The request body could not be parsed. Send a body that is valid for its Content-Type, such as a JSON object or array for application/json.";
const CHARSET = "The charset in the Content-Type is not supported. Send the body in UTF-8.";

describe.each([undefined, "development", "production"])("with NODE_ENV %s", (environment) => {
  it("setErrorHandler() answers with the status of the refusal", () => {
    const run = start(environment, "off");
    expect(run.results).toEqual({
      valid: { status: 201, body: { sent: { a: 1 } } },
      broken: { status: 400, body: { code: 400, error: BROKEN } },
      "too large": { status: 413, body: { code: 413, error: "request entity too large" } },
      charset: { status: 415, body: { code: 415, error: CHARSET } },
      path: { status: 400, body: { code: 400, error: expect.stringContaining("decoded") } },
      upstream: { status: 500, body: { code: 500, error: "An unexpected error occurred." } },
      known: { status: 409, body: { code: 409, error: "Closed" } },
    });
    // Only what is answered with a 5xx is logged.
    expect((run.stdout + run.stderr).match(/Unhandled error in \w+ [\w/]+/g)).toEqual([
      "Unhandled error in POST /orders/upstream",
    ]);
  }, 60_000);

  it("exception filters answer with the status of the refusal", () => {
    const { results } = start(environment, "on");
    expect(results).toMatchObject({
      valid: { status: 201 },
      broken: { status: 400, body: { status: 400, title: "Bad Request", detail: BROKEN } },
      "too large": { status: 413, body: { status: 413, detail: "request entity too large" } },
      charset: { status: 415, body: { status: 415, detail: CHARSET } },
      path: { status: 400, body: { status: 400 } },
      upstream: { status: 500, body: { status: 500 } },
      known: { status: 409, body: { status: 409, title: "Closed" } },
    });
    expect(JSON.stringify(results)).not.toContain("4111");
  }, 60_000);
});
