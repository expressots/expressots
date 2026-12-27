// Validation with a package missing.
//
// class-validator is installed and class-transformer is not: the
// application's classes carry their rules, and the framework cannot apply
// them. An application with a route for such a class does not start, in
// any environment, because serving it would let through what the rules
// forbid. A class with no rules has nothing to apply: it is served.
//
// Real applications are started in their own process, through
// bootstrap().

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

/** How a route of the application has its body checked by CreateUserDto. */
const usersRoutes = {
  named: `@Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto) {`,
  typed: `@Post("/users") create(@body() dto: CreateUserDto) {`,
  beside: `@Post("/users") create(@validatedQuery(NoteDto) note: NoteDto, @body() dto: CreateUserDto) {`,
  middleware: `@Post("/users", ValidateDTO(CreateUserDto)) create(@body() dto: CreateUserDto) {`,
  none: `@Post("/users") create(@body() dto: { nickname: string }) {`,
};
type Variant = keyof typeof usersRoutes;

const application = (variant: Variant) => `
import { AppExpress, body, controller, Post, validatedBody, validatedQuery } from "@expressots/adapter-express";
import { bootstrap, CreateModule, ValidateDTO } from "@expressots/core";
import { IsString, MinLength } from "class-validator";

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

class NoteDto {
  text!: string;
}

@controller("/api")
class ApiController {
  ${usersRoutes[variant]}
    return { saved: dto.nickname };
  }
  @Post("/notes") note(@body() dto: NoteDto) {
    return { saved: dto.text };
  }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([ApiController])]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse();
    this.Middleware.addValidation();
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

async function post(baseUrl: string, path: string, payload: unknown) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return {
    status: response.status,
    type: (response.headers.get("content-type") || "").split(";")[0],
    text: await response.text(),
  };
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address() as { port: number };
  const baseUrl = "http://127.0.0.1:" + address.port;
  return {
    invalidUser: await post(baseUrl, "/api/users", { nickname: "ab" }),
    validUser: await post(baseUrl, "/api/users", { nickname: "adalovelace" }),
    note: await post(baseUrl, "/api/notes", { text: "hello" }),
  };
}
`;

const files = (variant: Variant) => ({
  "app.cjs": compileApplication(application(variant), ts.ModuleKind.CommonJS),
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
  // Loaded before the application to stand for a project that never
  // installed class-transformer. Leaving it out of the folder is not
  // enough here: the framework is linked from this repository, where its
  // own development dependencies include the package.
  "without-class-transformer.cjs": `const Module = require("node:module");
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "class-transformer" || request.startsWith("class-transformer/")) {
    const error = new Error("Cannot find module '" + request + "'");
    error.code = "MODULE_NOT_FOUND";
    throw error;
  }
  return resolveFilename.call(this, request, ...rest);
};`,
});

interface Answer {
  status: number;
  type: string;
  text: string;
}

type Answers = Record<"invalidUser" | "validUser" | "note", Answer>;

function start(environment: string, installed: boolean, variant: Variant): ApplicationResult {
  return runApplication({
    files: files(variant),
    command: installed
      ? ["main.cjs"]
      : ["--require", "./without-class-transformer.cjs", "main.cjs"],
    env: { NODE_ENV: environment, PORT: "0", NO_COLOR: "1" },
  });
}

describe.each(["named", "middleware"] as const)("with both packages installed, %s", (variant) => {
  let answers: Answers;

  beforeAll(() => {
    answers = start("production", true, variant).results as Answers;
  }, 90_000);

  it("rejects what the rules forbid and serves the rest", () => {
    expect(answers.invalidUser.status).toBe(400);
    expect(answers.validUser.status).toBe(201);
    expect(answers.note.status).toBe(201);
  });
});

describe.each(["development", "production"])(
  "with class-transformer missing, in %s",
  (environment) => {
    it.each([
      [
        "named",
        "CreateUserDto declares validation rules, but class-transformer could not be loaded",
      ],
      [
        "typed",
        "CreateUserDto declares validation rules, but class-transformer could not be loaded",
      ],
      [
        "beside",
        "CreateUserDto declares validation rules, but class-transformer could not be loaded",
      ],
      ["middleware", "ValidateDTO(CreateUserDto) needs class-transformer"],
    ] as const)(
      "refuses the start of an application whose class declares rules: %s",
      (variant, summary) => {
        const run = start(environment, false, variant);
        const output = run.stdout + run.stderr;

        expect(run.results).toBeUndefined();
        expect(run.status).toBe(1);
        expect(output).toContain(summary);
        expect(output).toContain(
          variant === "middleware" ? "ValidateDTO(CreateUserDto)" : "ApiController.create",
        );
        expect(output).toContain("install class-validator and class-transformer");
        expect(output).toContain("EXP3002");
      },
      90_000,
    );

    it("serves an application whose classes declare none", () => {
      const { note } = start(environment, false, "none").results as Answers;

      expect(note.status).toBe(201);
      expect(JSON.parse(note.text)).toEqual({ saved: "hello" });
    }, 90_000);
  },
);
