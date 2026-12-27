// Error responses in production.
//
// Production is where a changed default costs the most, so two things are
// pinned here with real processes started through bootstrap(): an
// application that registers no error handler answers exactly as it did
// before 4.4, and an application that asks for problem documents gets
// them without anything about the failure leaking into the response.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get, Post, validatedBody } from "@expressots/adapter-express";
import { AppError, bootstrap, CreateModule } from "@expressots/core";
import { IsString, MinLength } from "class-validator";

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

@controller("/failures")
class FailingController {
  @Get("/unexpected") unexpected() {
    throw new Error("database password is hunter2");
  }
  @Get("/app-error") appError() {
    throw new AppError("User 42 not found", 404);
  }
  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto) {
    return { saved: dto.nickname };
  }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([FailingController])]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse();
    this.Middleware.addValidation();
    if (process.env.ERRORS === "problem") {
      this.Middleware.setErrorHandler({ problemJson: true });
    }
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

async function request(baseUrl: string, path: string, init?: RequestInit) {
  const response = await fetch(baseUrl + path, init);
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
    unexpected: await request(baseUrl, "/failures/unexpected"),
    appError: await request(baseUrl, "/failures/app-error"),
    missing: await request(baseUrl, "/failures/nowhere"),
    invalid: await request(baseUrl, "/failures/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nickname: "ab" }),
    }),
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
};

interface Answer {
  status: number;
  type: string;
  text: string;
}

type Answers = Record<"unexpected" | "appError" | "missing" | "invalid", Answer>;

function start(errors: "none" | "problem"): ApplicationResult {
  return runApplication({
    files,
    command: ["main.cjs"],
    env: { NODE_ENV: "production", PORT: "0", NO_COLOR: "1", ERRORS: errors },
  });
}

const TYPES = "https://doc.expresso-ts.com/docs/errors/";

describe("in production, an application that registers no error handler", () => {
  let run: ApplicationResult;
  let answers: Answers;

  beforeAll(() => {
    run = start("none");
    answers = run.results as Answers;
  }, 90_000);

  it("answers an unexpected error with a problem document that does not say what it was", () => {
    expect(answers.unexpected.status).toBe(500);
    expect(answers.unexpected.type).toBe("application/problem+json");
    expect(JSON.parse(answers.unexpected.text)).toMatchObject({
      detail: "An unexpected error occurred.",
      errorCode: "EXP2002",
    });
    expect(answers.unexpected.text).not.toMatch(/hunter2|stack/);
    // The log has it.
    expect(run.stdout + run.stderr).toContain("hunter2");
  });

  it("answers an AppError with a problem document under the error's status", () => {
    expect(answers.appError.status).toBe(404);
    expect(answers.appError.type).toBe("application/problem+json");
    expect(JSON.parse(answers.appError.text)).toMatchObject({ detail: "User 42 not found" });
  });

  it("answers a missing route with Express's page, as before 4.4", () => {
    expect(answers.missing.status).toBe(404);
    expect(answers.missing.type).toBe("text/html");
    expect(answers.missing.text).toContain("Cannot GET /failures/nowhere");
  });

  it("answers a failed validation as before 4.4", () => {
    expect(answers.invalid.status).toBe(400);
    expect(answers.invalid.type).toBe("application/json");
    expect(JSON.parse(answers.invalid.text)).not.toHaveProperty("errorCode");
  });

  it("prints no development warning about the missing handler", () => {
    expect(run.stdout + run.stderr).not.toContain("EXP2002");
  });
});

describe("in production, an application that asks for problem documents", () => {
  let run: ApplicationResult;
  let answers: Answers;

  beforeAll(() => {
    run = start("problem");
    answers = run.results as Answers;
  }, 90_000);

  it("answers an unexpected error without saying what it was", () => {
    expect(answers.unexpected.status).toBe(500);
    expect(answers.unexpected.type).toBe("application/problem+json");
    expect(JSON.parse(answers.unexpected.text)).toEqual({
      type: `${TYPES}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "An unexpected error occurred.",
      instance: "/failures/unexpected",
      errorCode: "EXP2002",
      code: 500,
      error: "An unexpected error occurred.",
    });
    expect(answers.unexpected.text).not.toContain("hunter2");
  });

  it("logs the unexpected error, as one JSON line that carries it", () => {
    const lines = (run.stdout + "\n" + run.stderr)
      .split("\n")
      .filter((line) => line.includes("Unhandled error in"));

    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]) as {
      level: string;
      message: string;
      error: { message: string };
    };
    expect(entry.level).toBe("ERROR");
    expect(entry.message).toBe("Unhandled error in GET /failures/unexpected");
    expect(entry.error.message).toBe("database password is hunter2");
  });

  it("answers an AppError with its status and message", () => {
    expect(answers.appError.status).toBe(404);
    expect(answers.appError.type).toBe("application/problem+json");
    expect(JSON.parse(answers.appError.text)).toMatchObject({
      type: `${TYPES}not-found`,
      title: "Not Found",
      detail: "User 42 not found",
      code: 404,
      error: "User 42 not found",
    });
  });

  it("answers a missing route with a problem document", () => {
    expect(answers.missing.status).toBe(404);
    expect(answers.missing.type).toBe("application/problem+json");
    expect(JSON.parse(answers.missing.text)).toMatchObject({
      type: `${TYPES}not-found`,
      title: "Route Not Found",
      status: 404,
      errorCode: "EXP2003",
    });
  });

  it("answers a failed validation with a problem document", () => {
    expect(answers.invalid.status).toBe(400);
    expect(answers.invalid.type).toBe("application/problem+json");
    expect(JSON.parse(answers.invalid.text)).toMatchObject({
      type: `${TYPES}validation-failed`,
      title: "Validation Failed",
      status: 400,
      errorCode: "EXP3003",
    });
  });
});
