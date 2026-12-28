// What a running application writes with `EXPRESSOTS_LOG=json`, and
// without it.
//
// A real application is started in its own process, logs a line, takes a
// request that raises a development warning, and exits. Its two output
// streams are read back whole: the promise of the variable is that every
// line the framework writes is one JSON object, so every line is checked.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, body, controller, Get, Post } from "@expressots/adapter-express";
import { createTestApp, CreateModule, Logger } from "@expressots/core";

@controller("/hello")
class HelloController {
  private readonly logger = new Logger();

  @Get("/") hello() {
    this.logger.info("saying hello", "hello-controller");
    return { ok: true };
  }
  @Post("/") create(@body() dto: { name: string }) {
    return { received: typeof dto };
  }
}

// No body parser, so the POST raises the EXP2001 development warning.
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HelloController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const testApp = await createTestApp(App, { autoCleanup: false });
  try {
    const hello = await fetch(testApp.baseUrl + "/hello");
    await hello.text();
    const created = await fetch(testApp.baseUrl + "/hello", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "ada" }),
    });
    await created.text();
    return { hello: hello.status, created: created.status };
  } finally {
    await testApp.cleanup();
  }
}
`;

const files = {
  "app.cjs": compileApplication(application, ts.ModuleKind.CommonJS),
  "main.cjs": `const fs = require("node:fs");
require("./app.cjs").run().then(
  (results) => {
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`,
};

function start(env: Record<string, string>): ApplicationResult {
  return runApplication({ files, command: ["main.cjs"], env });
}

function lines(text: string): Array<string> {
  return text.split("\n").filter((line) => line.length > 0);
}

/** Parse every line, failing with the line that is not JSON. */
function parsed(text: string): Array<Record<string, unknown>> {
  return lines(text).map((line) => {
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      throw new Error(`not a JSON line: ${line}`);
    }
  });
}

const ESCAPE = "\u001b[";

describe("an application run with EXPRESSOTS_LOG=json", () => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start({ EXPRESSOTS_LOG: "json" });
  }, 90_000);

  it("serves requests as usual", () => {
    expect(run.results).toEqual({ hello: 200, created: 201 });
  });

  it("writes nothing but JSON objects, one per line, on both streams", () => {
    expect(parsed(run.stdout).length).toBeGreaterThan(0);
    expect(parsed(run.stderr).length).toBeGreaterThan(0);
  });

  it("writes no colour codes", () => {
    expect(run.stdout).not.toContain(ESCAPE);
    expect(run.stderr).not.toContain(ESCAPE);
  });

  it("reports the start as one line carrying the banner's facts", () => {
    const started = parsed(run.stdout).filter((entry) =>
      String(entry.message).startsWith("ExpressoTS v"),
    );

    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      level: "INFO",
      context: "app",
      message: expect.stringMatching(/^ExpressoTS v\d+\.\d+\.\d+\S* started on port \d+$/),
      data: {
        environment: "test",
        port: expect.any(Number),
        controllers: 1,
        routes: 2,
        node: process.version,
      },
    });
  });

  it("writes the application's own log lines in the same format", () => {
    expect(parsed(run.stdout)).toContainEqual(
      expect.objectContaining({
        level: "INFO",
        message: "saying hello",
        context: "hello-controller",
      }),
    );
  });

  it("gives a development warning its code as a field", () => {
    const warnings = parsed(run.stderr).filter((entry) => entry.code === "EXP2001");

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: "WARN", context: "dev-warning" });
    expect(warnings[0].message).toContain("@body() is undefined in HelloController.create");
    expect(warnings[0].message).toContain("Fix: call this.Middleware.parse()");
  });
});

describe("the same application without the variable", () => {
  it("writes text, and no colour codes when its output is not a terminal", () => {
    const run = start({});

    expect(run.results).toEqual({ hello: 200, created: 201 });
    expect(run.stdout).toMatch(/^\[ExpressoTS\] .* INFO {2}\[app\] ExpressoTS v/m);
    expect(run.stdout).toContain("saying hello");
    expect(run.stdout).not.toContain(ESCAPE);
    expect(run.stderr).not.toContain(ESCAPE);
  }, 90_000);

  it("still colours its output when colour is asked for", () => {
    const run = start({ FORCE_COLOR: "1" });

    expect(run.stdout).toContain(ESCAPE);
  }, 90_000);

  it("drops colour under NO_COLOR even when the terminal would take it", () => {
    const run = start({ NO_COLOR: "1" });

    expect(run.stdout).not.toContain(ESCAPE);
  }, 90_000);
});
