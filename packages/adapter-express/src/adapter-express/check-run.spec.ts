// A check run, end to end: an application started with EXPRESSOTS_CHECK=1
// does what it does at startup, reports, and exits without listening.
//
// Real applications are started in their own process through bootstrap(),
// as an application's main.ts does, because what matters here is what the
// process does: its exit status, what it leaves running, what it prints.

import { spawn, type ChildProcess } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const base = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule, inject, provide } from "@expressots/core";
import * as fs from "node:fs";
`;

const healthy = `${base}
@provide(Greeter)
class Greeter {
  greet() { return "hello"; }
}

@controller("/hello")
class HelloController {
  constructor(@inject(Greeter) private readonly greeter: Greeter) {}
  @Get("/") hello() { return this.greeter.greet(); }
  @Get("/again") again() { return this.greeter.greet(); }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HelloController])]);
  globalConfiguration() {}
  async configureServices() {
    fs.writeFileSync("configured.marker", "");
    this.Middleware.parse();
  }
  async postServerInitialization() {
    fs.writeFileSync("started.marker", "");
  }
  async serverShutdown() {}
}

bootstrap(App).then(() => {
  // Reached only by a real start.
  fs.writeFileSync("listening.marker", "");
  setTimeout(() => process.exit(0), 200);
});
`;

const unbound = `${base}
class Mailer {
  send() {}
}

@provide(UserService)
class UserService {
  constructor(@inject(Mailer) private readonly mailer: Mailer) {}
}

@controller("/users")
class UserController {
  constructor(@inject(UserService) private readonly users: UserService) {}
  @Get("/") list() { return []; }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([UserController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

bootstrap(App);
`;

/** Markers the application left in its folder, read before it is removed. */
const listMarkers = `
process.on("exit", () => {
  const fs = require("node:fs");
  const markers = fs.readdirSync(".").filter((name) => name.endsWith(".marker")).sort();
  fs.writeFileSync("markers.json", JSON.stringify(markers));
});
`;

function start(source: string, env: Record<string, string>): ApplicationResult {
  return runApplication({
    files: {
      "main.cjs": listMarkers + compileApplication(source, ts.ModuleKind.CommonJS),
    },
    command: ["main.cjs"],
    env: { NODE_ENV: "development", NO_COLOR: "1", PORT: "0", ...env },
    collect: ["markers.json"],
  });
}

const check = { EXPRESSOTS_CHECK: "1", EXPRESSOTS_CHECK_RESULT: "results.json" };

describe("a check run of an application that would start", () => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start(healthy, check);
  }, 90_000);

  it("exits with status 0", () => {
    expect(run.status).toBe(0);
  });

  it("reports what it resolved", () => {
    expect(run.results).toEqual({
      ok: true,
      controllers: 1,
      routes: 2,
      providers: expect.any(Number),
      durationMs: expect.any(Number),
    });
  });

  it("says so in one line, and prints no banner", () => {
    expect(run.stdout).toContain("Check passed: 1 controller, 2 routes and");
    expect(run.stdout).toContain("No port was opened.");
    expect(run.stdout).not.toContain("ExpressoTS v");
  });

  it("runs the application's configuration, and nothing that follows listening", () => {
    expect(run.collected["markers.json"]).toEqual(["configured.marker"]);
  });
});

describe("a check run of an application with a development warning", () => {
  it("passes, and reports the warning it prints as data too", () => {
    const unchecked = healthy
      .replace("controller, Get }", "controller, Get, Post, validatedBody }")
      .replace(
        '@Get("/again")',
        '@Post("/") create(@validatedBody() body: object) { return body; }\n  @Get("/again")',
      );
    const run = start(unchecked, check);
    if (!run.results) {
      throw new Error(
        `The check run left no result. Status: ${run.status}\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`,
      );
    }

    expect(run.status).toBe(0);
    expect(run.results).toMatchObject({
      ok: true,
      routes: 3,
      warnings: [
        {
          code: "EXP3001",
          summary: expect.stringContaining("HelloController.create does not validate"),
          why: expect.any(String),
          fix: expect.stringContaining("name the schema in the decorator"),
        },
      ],
    });
    const { warnings } = run.results as { warnings: Array<{ summary: string }> };
    expect(run.stdout + run.stderr).toContain(warnings[0].summary);
  }, 90_000);
});

describe("the same application started for real", () => {
  it("listens, and runs what follows", () => {
    const run = start(healthy, {});

    expect(run.status).toBe(0);
    expect(run.results).toBeUndefined();
    expect(run.collected["markers.json"]).toEqual([
      "configured.marker",
      "listening.marker",
      "started.marker",
    ]);
  }, 90_000);
});

describe("a check run next to a server that is already running", () => {
  let holder: ChildProcess;
  let port: string;

  beforeAll(async () => {
    holder = spawn(
      process.execPath,
      [
        "-e",
        "const s=require('http').createServer((q,r)=>r.end('held')).listen(0,'127.0.0.1',()=>console.log(s.address().port))",
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    port = await within(
      holder,
      30_000,
      new Promise<string>((resolve) => {
        holder.stdout!.once("data", (chunk: Buffer) => resolve(chunk.toString().trim()));
      }),
    );
  }, 40_000);

  afterAll(() => {
    holder.kill();
  });

  it("leaves the server on that port running", async () => {
    // A real start frees the port it is given by stopping what holds it.
    const run = start(healthy, { ...check, PORT: port });

    expect(run.status).toBe(0);
    const answer = await fetch(`http://127.0.0.1:${port}/`);
    expect(await answer.text()).toBe("held");
  }, 90_000);
});

describe("a check run of an application with a dependency nothing provides", () => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start(unbound, check);
  }, 90_000);

  it("exits with status 1", () => {
    expect(run.status).toBe(1);
  });

  it("reports the error a real start would raise, with its code and fix", () => {
    expect(run.results).toMatchObject({
      ok: false,
      error: {
        name: "FrameworkError",
        code: "EXP1001",
        summary: "No matching bindings found for serviceIdentifier: Mailer",
        requestedBy: "UserService (constructor argument 0)",
        dependencyChain: ["UserController", "UserService", "Mailer"],
        fix: expect.stringContaining("@provide(Mailer)"),
      },
    });
  });

  it("prints the error once", () => {
    const output = `${run.stdout}\n${run.stderr}`;

    expect(output.split("No matching bindings found for serviceIdentifier: Mailer")).toHaveLength(
      2,
    );
    expect(output).toContain("Code: EXP1001");
  });
});

// A micro API has no container, and reaches the port by another road.
const microFunction = `
import { micro } from "@expressots/adapter-express";
import * as fs from "node:fs";

const app = micro({ showBanner: false });
app.get("/hello", () => ({ ok: true }));
app.post("/hello", () => ({ ok: true }));

app.listen(Number(process.env.PORT) || 0).then(() => {
  // Reached only by a real start.
  fs.writeFileSync("listening.marker", "");
  setTimeout(() => process.exit(0), 200);
});
`;

const microClass = `
import { createMicroAPI } from "@expressots/adapter-express";
import * as fs from "node:fs";

const app = createMicroAPI();
app.Route.get("/hello", (req: any, res: any) => res.json({ ok: true }));

app.listen(Number(process.env.PORT) || 0).then(() => {
  fs.writeFileSync("listening.marker", "");
  setTimeout(() => process.exit(0), 200);
});
`;

describe.each([
  { name: "micro()", source: microFunction, routes: 2 },
  { name: "createMicroAPI()", source: microClass, routes: 1 },
])("a check run of an application built with $name", ({ source, routes }) => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start(source, check);
  }, 90_000);

  it("exits with status 0 and reports the routes that registered", () => {
    expect(run.status).toBe(0);
    expect(run.results).toEqual({ ok: true, routes, durationMs: expect.any(Number) });
    expect(run.stdout).toContain("No port was opened.");
  });

  it("does not listen", () => {
    expect(run.collected["markers.json"]).toEqual([]);
  });

  it("listens when started for real", () => {
    const real = start(source, {});

    expect(real.status).toBe(0);
    expect(real.collected["markers.json"]).toEqual(["listening.marker"]);
  }, 90_000);
});
