// Validation with a package missing.
//
// class-validator is installed and class-transformer is not: the
// application's classes carry their rules, and the framework cannot apply
// them. A request for a class with rules is refused in every environment,
// because accepting it would let through what the rules forbid. A class
// with no rules has nothing to apply, and its requests are served. Beside a
// parameter that names a schema the request is served too, as before, and
// the start says that the rules of the class are not applied.
//
// Real applications are started in their own process, through
// bootstrap().

import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import {
  AppExpress, body, controller, Post, validatedBody, validatedParam,
} from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import { z } from "zod";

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
  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto) {
    return { saved: dto.nickname };
  }
  @Post("/users/:id") rename(
    @validatedParam("id", z.string().min(1)) id: string,
    @body() dto: CreateUserDto,
  ) {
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
    invalidBeside: await post(baseUrl, "/api/users/7", { nickname: "ab" }),
    validBeside: await post(baseUrl, "/api/users/7", { nickname: "adalovelace" }),
    note: await post(baseUrl, "/api/notes", { text: "hello" }),
  };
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
};

interface Answer {
  status: number;
  type: string;
  text: string;
}

type Answers = Record<
  "invalidUser" | "validUser" | "invalidBeside" | "validBeside" | "note",
  Answer
>;

const NOT_CHECKED = "ApiController.rename does not check the rules of CreateUserDto";

function start(environment: string, installed: boolean): ApplicationResult {
  return runApplication({
    files,
    installed: [...defaultInstalled, "zod"],
    command: installed
      ? ["main.cjs"]
      : ["--require", "./without-class-transformer.cjs", "main.cjs"],
    env: { NODE_ENV: environment, PORT: "0", NO_COLOR: "1" },
  });
}

describe("with both packages installed", () => {
  let run: ApplicationResult;
  let answers: Answers;

  beforeAll(() => {
    run = start("production", true);
    answers = run.results as Answers;
  }, 90_000);

  it("rejects what the rules forbid and serves the rest", () => {
    expect(answers.invalidUser.status).toBe(400);
    expect(answers.validUser.status).toBe(201);
    expect(answers.note.status).toBe(201);
  });

  it("does the same beside a parameter that names a schema, and warns of nothing", () => {
    expect(answers.invalidBeside.status).toBe(400);
    expect(answers.validBeside.status).toBe(201);
    expect(run.stdout + run.stderr).not.toContain("EXP3002");
  });
});

describe.each(["development", "production"])(
  "with class-transformer missing, in %s",
  (environment) => {
    let run: ApplicationResult;
    let answers: Answers;

    beforeAll(() => {
      run = start(environment, false);
      answers = run.results as Answers;
    }, 90_000);

    it("refuses a request whose class declares rules, valid or not", () => {
      expect(answers.invalidUser.status).toBe(500);
      expect(answers.validUser.status).toBe(500);
    });

    it("says why in the log, with the code and the fix", () => {
      const output = run.stdout + run.stderr;

      expect(output).toContain(
        "CreateUserDto declares validation rules, but class-transformer could not be loaded",
      );
      expect(output).toContain("install class-validator and class-transformer");
      expect(output).toContain("EXP3002");
    });

    it("serves the class beside a parameter that names a schema, and says so at the start", () => {
      expect(answers.invalidBeside.status).toBe(201);
      expect(answers.validBeside.status).toBe(201);

      const output = run.stdout + run.stderr;
      expect(output).toContain(`${NOT_CHECKED}: class-transformer could not be loaded.`);
      expect(output.split(NOT_CHECKED)).toHaveLength(2);
    });

    it("serves a request whose class declares no rules", () => {
      expect(answers.note.status).toBe(201);
      expect(JSON.parse(answers.note.text)).toEqual({ saved: "hello" });
    });
  },
);

describe("with class-transformer missing, what the client is told", () => {
  it("is the reason and the code in development", () => {
    const { invalidUser } = start("development", false).results as Answers;

    expect(invalidUser.type).toBe("application/problem+json");
    expect(JSON.parse(invalidUser.text)).toMatchObject({
      status: 500,
      errorCode: "EXP3002",
      detail: expect.stringContaining("class-transformer could not be loaded"),
    });
  }, 90_000);

  it("is nothing about the application in production", () => {
    const { invalidUser } = start("production", false).results as Answers;

    expect(invalidUser.text).not.toContain("class-transformer");
    expect(invalidUser.text).not.toContain("CreateUserDto");
  }, 90_000);
});
