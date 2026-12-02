// Where the development warnings print, and where they stay silent.
//
// The warnings are for a person or an agent building the application.
// They must reach the output in development and must not reach it in
// production, or when they are switched off. That is decided by the
// process's environment, so real applications are started in their own
// process, through bootstrap() as an application's main.ts does, and
// every byte of both output streams is searched.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, body, controller, Post, validatedBody } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

// A class with no validation rules. One that declares rules is refused
// when they cannot be applied, in every environment, and that is covered
// by validation-missing-package.spec.ts.
class CreateUserDto {
  nickname!: string;
}

// Asks for the body to be validated against that class.
@controller("/explicit")
class ExplicitController {
  @Post("/") create(@validatedBody(CreateUserDto) dto: CreateUserDto) {
    return { received: typeof dto };
  }
}

@controller("/typed")
class TypedController {
  @Post("/") create(@body() dto: CreateUserDto) {
    return { received: typeof dto };
  }
}

// As a build without decorator metadata (tsx, esbuild) leaves it.
@controller("/untyped")
class UntypedController {
  @Post("/") create(@body() dto: CreateUserDto) {
    return { received: typeof dto };
  }
}
Reflect.deleteMetadata("design:paramtypes", UntypedController.prototype, "create");

const validated = process.env.APP_VARIANT === "validated";

class App extends AppExpress {
  private readonly modules = this.configContainer([
    CreateModule([ExplicitController, TypedController, UntypedController]),
  ]);
  globalConfiguration() {}
  async configureServices() {
    if (validated) {
      this.Middleware.parse();
      this.Middleware.addValidation();
    }
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

async function post(baseUrl: string, path: string) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname: "ab" }),
  });
  await response.text();
  return response.status;
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address();
  const baseUrl = "http://127.0.0.1:" + (address as { port: number }).port;
  // Twice each: a warning is printed once however often its trap is hit.
  const results: Record<string, number[]> = {
    typed: [await post(baseUrl, "/typed"), await post(baseUrl, "/typed")],
    untyped: [await post(baseUrl, "/untyped"), await post(baseUrl, "/untyped")],
  };
  if (validated) {
    results.explicit = [await post(baseUrl, "/explicit"), await post(baseUrl, "/explicit")];
  }
  return results;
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
  // Loaded before the application to stand for a project that installed
  // neither class-validator nor class-transformer. Leaving them out of the
  // folder is not enough here: the framework is linked from this
  // repository, where its own development dependencies include both.
  "without-validation-packages.cjs": `const Module = require("node:module");
const resolveFilename = Module._resolveFilename;
const hidden = ["class-validator", "class-transformer"];
Module._resolveFilename = function (request, ...rest) {
  if (hidden.some((name) => request === name || request.startsWith(name + "/"))) {
    const error = new Error("Cannot find module '" + request + "'");
    error.code = "MODULE_NOT_FOUND";
    throw error;
  }
  return resolveFilename.call(this, request, ...rest);
};`,
};

/**
 * `unparsed` has no body parser, which is the EXP2001 trap. `validated`
 * has a parser and validation, and neither validation package is
 * installed: the handler whose body type was not emitted is the EXP3001
 * trap, and the handler that asks for a class to be validated when
 * nothing can validate it is the EXP3002 trap.
 */
function start(variant: "unparsed" | "validated", env: Record<string, string>): ApplicationResult {
  return runApplication({
    files,
    command:
      variant === "validated"
        ? ["--require", "./without-validation-packages.cjs", "main.cjs"]
        : ["main.cjs"],
    env: { PORT: "0", NO_COLOR: "1", APP_VARIANT: variant, ...env },
  });
}

/** How many times a warning with the given code was printed. */
function printed(run: ApplicationResult, code: string): number {
  return (run.stdout + run.stderr).split(`Code: ${code}`).length - 1;
}

/** Whether the code appears anywhere in the output, in any format. */
function mentioned(run: ApplicationResult, code: string): boolean {
  return (run.stdout + run.stderr).includes(code);
}

const served = { typed: [201, 201], untyped: [201, 201] };
const servedValidated = { ...served, explicit: [201, 201] };

describe("in development", () => {
  let unparsed: ApplicationResult;
  let validated: ApplicationResult;

  beforeAll(() => {
    unparsed = start("unparsed", { NODE_ENV: "development" });
    validated = start("validated", { NODE_ENV: "development" });
  }, 120_000);

  it("serves every request", () => {
    expect(unparsed.results).toEqual(served);
    expect(validated.results).toEqual(servedValidated);
  });

  it("prints EXP2001 once when no body parser handled the request", () => {
    expect(printed(unparsed, "EXP2001")).toBe(1);
    expect(unparsed.stdout + unparsed.stderr).toContain("@body() is undefined in");
  });

  it("prints EXP3001 once when the body type was not emitted", () => {
    expect(printed(validated, "EXP3001")).toBe(1);
  });

  it("prints EXP3002 once when the validation packages are missing", () => {
    expect(printed(validated, "EXP3002")).toBe(1);
  });
});

describe.each([
  ["in production", { NODE_ENV: "production" }],
  ["in production with JSON logs asked for", { NODE_ENV: "production", EXPRESSOTS_LOG: "json" }],
  ["with the warnings switched off", { NODE_ENV: "development", EXPRESSOTS_DEV_WARNINGS: "off" }],
])("%s", (_name, env: Record<string, string>) => {
  let unparsed: ApplicationResult;
  let validated: ApplicationResult;

  beforeAll(() => {
    unparsed = start("unparsed", env);
    validated = start("validated", env);
  }, 120_000);

  it("serves every request as it does in development", () => {
    expect(unparsed.results).toEqual(served);
    expect(validated.results).toEqual(servedValidated);
  });

  it("prints none of the three warnings, on either stream", () => {
    expect(mentioned(unparsed, "EXP2001")).toBe(false);
    expect(mentioned(validated, "EXP3001")).toBe(false);
    expect(mentioned(validated, "EXP3002")).toBe(false);
  });
});
