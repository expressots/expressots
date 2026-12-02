// What a client receives when a request fails, in each way an application
// can be set up to handle errors.
//
// Real applications are started and sent requests over HTTP. The response
// is read whole: status, media type and body.

import "reflect-metadata";
import {
  AppError,
  createTestApp,
  CreateModule,
  Logger,
  type TestAppResult,
} from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import { AppExpress } from "./application-express";
import { Consumes } from "./express-utils/content-negotiation-decorators";
import { body, controller, Get, Post } from "./express-utils/decorators";
import { validatedBody } from "./express-utils/validation-decorators";

const TYPES = "https://doc.expresso-ts.com/docs/errors/";

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

@controller("/failures")
class FailingController {
  @Get("/unexpected") unexpected(): never {
    throw new TypeError("Cannot read properties of undefined (reading 'email')");
  }

  @Get("/unexpected-later") async later(): Promise<never> {
    await new Promise((resolve) => setTimeout(resolve, 1));
    throw new Error("the database went away");
  }

  @Get("/app-error") appError(): never {
    throw new AppError("User 42 not found", 404);
  }

  @Post("/echo") echo(@body() payload: unknown): unknown {
    return payload;
  }

  @Post("/json-only") @Consumes("application/json") jsonOnly(): { ok: boolean } {
    return { ok: true };
  }

  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto): { saved: string } {
    return { saved: dto.nickname };
  }
}

interface Answer {
  status: number;
  type: string;
  body: Record<string, unknown>;
  text: string;
}

async function request(baseUrl: string, path: string, init?: RequestInit): Promise<Answer> {
  const response = await fetch(`${baseUrl}${path}`, init);
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Not JSON: the caller looks at `text`.
  }
  return {
    status: response.status,
    type: (response.headers.get("content-type") ?? "").split(";")[0],
    body: parsed,
    text,
  };
}

const json = (payload: string): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: payload,
});

/** Start an application whose `configureServices` is the given function. */
function startWith(configure: (app: AppExpress) => void): Promise<TestAppResult> {
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([FailingController])]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.parse();
      this.Middleware.addValidation();
      configure(this);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  return createTestApp(App, { autoCleanup: false });
}

let errors: Array<{ message: string; error: unknown }> = [];

beforeAll(() => {
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  jest
    .spyOn(Logger.prototype, "error")
    .mockImplementation((message: string, _module?: string, error?: unknown) => {
      errors.push({ message, error });
    });
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe("an application that registers no error handler, outside production", () => {
  let app: TestAppResult;

  beforeAll(async () => {
    errors = [];
    app = await startWith(() => undefined);
  });

  afterAll(async () => {
    await app.cleanup();
  });

  it("answers an unexpected error with a problem document that says what failed", async () => {
    const answer = await request(app.baseUrl, "/failures/unexpected?debug=1");

    expect(answer.status).toBe(500);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toEqual({
      type: `${TYPES}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "Cannot read properties of undefined (reading 'email')",
      instance: "/failures/unexpected",
      errorCode: "EXP2002",
      stack: expect.any(Array),
    });
    const stack = answer.body.stack as Array<string>;
    expect(stack[0]).toBe("TypeError: Cannot read properties of undefined (reading 'email')");
    expect(stack[1]).toContain("FailingController.unexpected");
  });

  it("answers an error from an async handler the same way", async () => {
    const answer = await request(app.baseUrl, "/failures/unexpected-later");

    expect(answer.status).toBe(500);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body.detail).toBe("the database went away");
  });

  it("logs each unexpected error with the error itself", () => {
    expect(errors.map((entry) => entry.message)).toEqual([
      "Unhandled error in GET /failures/unexpected",
      "Unhandled error in GET /failures/unexpected-later",
    ]);
    expect(errors[0].error).toBeInstanceOf(TypeError);
  });

  it("answers an AppError with its status and message, and does not log it", async () => {
    errors = [];

    const answer = await request(app.baseUrl, "/failures/app-error");

    expect(answer.status).toBe(404);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({
      type: `${TYPES}not-found`,
      title: "Not Found",
      status: 404,
      detail: "User 42 not found",
      instance: "/failures/app-error",
    });
    expect(answer.body).not.toHaveProperty("errorCode");
    expect(errors).toEqual([]);
  });

  it("answers a malformed JSON body with 400, not 500", async () => {
    const answer = await request(app.baseUrl, "/failures/echo", json('{"nickname": '));

    expect(answer.status).toBe(400);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({
      type: `${TYPES}bad-request`,
      title: "Bad Request",
      status: 400,
    });
    expect(String(answer.body.detail)).toMatch(/JSON/);
  });

  it("answers a missing route with a problem document and its code", async () => {
    const answer = await request(app.baseUrl, "/failures/nowhere");

    expect(answer.status).toBe(404);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({
      type: `${TYPES}not-found`,
      title: "Route Not Found",
      status: 404,
      detail: "Route 'GET /failures/nowhere' does not exist",
      errorCode: "EXP2003",
    });
  });

  it("answers an unsupported media type with a problem document and its code", async () => {
    const answer = await request(app.baseUrl, "/failures/json-only", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });

    expect(answer.status).toBe(415);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({
      type: `${TYPES}unsupported-media-type`,
      title: "Unsupported Media Type",
      status: 415,
      errorCode: "EXP2004",
    });
  });

  it("answers a failed validation as it did before", async () => {
    const answer = await request(app.baseUrl, "/failures/users", json('{"nickname":"ab"}'));

    expect(answer.status).toBe(400);
    expect(answer.type).toBe("application/json");
    expect(answer.body).toMatchObject({ title: "Validation Failed", status: 400 });
    expect(answer.body).not.toHaveProperty("errorCode");
  });
});

describe("an application that calls setErrorHandler() with no options", () => {
  let app: TestAppResult;

  beforeAll(async () => {
    app = await startWith((self) => self.Middleware.setErrorHandler());
  });

  afterAll(async () => {
    await app.cleanup();
  });

  it("answers as it did before 4.4", async () => {
    const appError = await request(app.baseUrl, "/failures/app-error");
    const unexpected = await request(app.baseUrl, "/failures/unexpected");

    expect(appError).toMatchObject({
      status: 404,
      type: "application/json",
      body: { code: 404, error: "User 42 not found" },
    });
    expect(Object.keys(appError.body)).toEqual(["code", "error"]);
    expect(unexpected).toMatchObject({
      status: 500,
      type: "application/json",
      body: { code: 500, error: "An unexpected error occurred." },
    });
    expect(Object.keys(unexpected.body)).toEqual(["code", "error"]);
  });
});

describe("an application that calls setErrorHandler({ problemJson: true })", () => {
  let app: TestAppResult;

  beforeAll(async () => {
    errors = [];
    app = await startWith((self) => self.Middleware.setErrorHandler({ problemJson: true }));
  });

  afterAll(async () => {
    await app.cleanup();
  });

  it("answers an AppError with a problem document that keeps code and error", async () => {
    const answer = await request(app.baseUrl, "/failures/app-error");

    expect(answer.status).toBe(404);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toEqual({
      type: `${TYPES}not-found`,
      title: "Not Found",
      status: 404,
      detail: "User 42 not found",
      instance: "/failures/app-error",
      code: 404,
      error: "User 42 not found",
    });
  });

  it("answers an unexpected error with a problem document, and logs it", async () => {
    const answer = await request(app.baseUrl, "/failures/unexpected");

    expect(answer.status).toBe(500);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toEqual({
      type: `${TYPES}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "Cannot read properties of undefined (reading 'email')",
      instance: "/failures/unexpected",
      errorCode: "EXP2002",
      code: 500,
      error: "An unexpected error occurred.",
    });
    expect(errors.map((entry) => entry.message)).toEqual([
      "Unhandled error in GET /failures/unexpected",
    ]);
  });

  it("answers a malformed JSON body with 400", async () => {
    const answer = await request(app.baseUrl, "/failures/echo", json('{"nickname": '));

    expect(answer.status).toBe(400);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({ type: `${TYPES}bad-request`, status: 400, code: 400 });
  });

  it("answers a missing route with a problem document", async () => {
    const answer = await request(app.baseUrl, "/failures/nowhere");

    expect(answer.status).toBe(404);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({ type: `${TYPES}not-found`, errorCode: "EXP2003" });
  });

  it("answers a failed validation with a problem document that keeps its errors", async () => {
    const answer = await request(app.baseUrl, "/failures/users", json('{"nickname":"ab"}'));

    expect(answer.status).toBe(400);
    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toMatchObject({
      type: `${TYPES}validation-failed`,
      title: "Validation Failed",
      status: 400,
      detail: '1 validation error in field "nickname"',
      instance: "/failures/users",
      errorCode: "EXP3003",
    });
    const fieldErrors = answer.body.errors as Array<{ field: string }>;
    expect(fieldErrors).toHaveLength(1);
    expect(fieldErrors[0].field).toBe("nickname");
  });

  it("still serves a valid request", async () => {
    const answer = await request(
      app.baseUrl,
      "/failures/users",
      json('{"nickname":"adalovelace"}'),
    );

    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({ saved: "adalovelace" });
  });
});
