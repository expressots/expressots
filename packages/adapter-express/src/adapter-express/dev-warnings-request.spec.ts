// The request-path development warnings in a running application.
//
// Two real applications are started and sent requests over HTTP. What the
// framework logged is read back, to check that each warning appears when
// its trap is hit, names the handler and the fix, appears once, and stays
// away when the application is set up correctly.

import "reflect-metadata";
import { createTestApp, CreateModule, Logger, type TestAppResult } from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import { AppExpress } from "./application-express";
import { body, controller, Post } from "./express-utils/decorators";
import { validatedBody } from "./express-utils/validation-decorators";

let warnings: Array<string> = [];

beforeAll(() => {
  jest.spyOn(Logger.prototype, "warn").mockImplementation((message: string) => {
    warnings.push(message);
  });
});

afterAll(() => {
  jest.restoreAllMocks();
});

/** The warnings logged with the given code. */
function logged(code: string): Array<string> {
  return warnings.filter((message) => message.includes(`Code: ${code}`));
}

async function post(baseUrl: string, path: string, payload: unknown): Promise<number> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  await response.text();
  return response.status;
}

describe("an application with no body parser", () => {
  @controller("/unparsed")
  class UnparsedController {
    @Post("/") create(@body() dto: { nickname: string }): { received: string } {
      return { received: typeof dto };
    }
  }

  class UnparsedApp extends AppExpress {
    // This file loads the controllers of two applications. Each serves its own.
    private readonly modules = this.configContainer([CreateModule([UnparsedController])], {
      controllers: "listed",
    });
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {}
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }

  let testApp: TestAppResult;

  beforeAll(async () => {
    warnings = [];
    testApp = await createTestApp(UnparsedApp, { autoCleanup: false });
  });

  afterAll(async () => {
    await testApp.cleanup();
  });

  it("serves the request and says why @body() was undefined", async () => {
    expect(await post(testApp.baseUrl, "/unparsed", { nickname: "ada" })).toBe(201);

    expect(logged("EXP2001")).toEqual([
      [
        "@body() is undefined in UnparsedController.create, but the request carried a body.",
        '  Why: no body parser handled it. Either none is registered, or none accepts the content type "application/json".',
        "  Fix: call this.Middleware.parse() in configureServices() for JSON and URL-encoded bodies, or add a parser for the content type.",
        "  Code: EXP2001",
      ].join("\n"),
    ]);
  });

  it("says it once, however many requests follow", async () => {
    await post(testApp.baseUrl, "/unparsed", { nickname: "grace" });
    await post(testApp.baseUrl, "/unparsed", { nickname: "edsger" });

    expect(logged("EXP2001")).toHaveLength(1);
  });
});

describe("an application with a body parser and validation", () => {
  class CreateUserDto {
    @IsString()
    @MinLength(5)
    nickname!: string;
  }

  @controller("/typed")
  class TypedController {
    @Post("/") create(@body() dto: CreateUserDto): { saved: string } {
      return { saved: dto.nickname };
    }
  }

  // As a build without decorator metadata (tsx, esbuild) leaves it: the
  // decorators ran, and the compiler recorded no parameter types.
  @controller("/untyped")
  class UntypedController {
    @Post("/") create(@body() dto: CreateUserDto): { saved: string } {
      return { saved: dto.nickname };
    }
  }
  Reflect.deleteMetadata("design:paramtypes", UntypedController.prototype, "create");

  @controller("/explicit")
  class ExplicitController {
    @Post("/") create(@validatedBody(CreateUserDto) dto: CreateUserDto): { saved: string } {
      return { saved: dto.nickname };
    }
  }
  Reflect.deleteMetadata("design:paramtypes", ExplicitController.prototype, "create");

  class ValidatedApp extends AppExpress {
    private readonly modules = this.configContainer(
      [CreateModule([TypedController, UntypedController, ExplicitController])],
      { controllers: "listed" },
    );
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.parse();
      this.Middleware.addValidation();
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }

  let testApp: TestAppResult;

  beforeAll(async () => {
    warnings = [];
    testApp = await createTestApp(ValidatedApp, { autoCleanup: false });
  });

  afterAll(async () => {
    await testApp.cleanup();
  });

  it("validates a typed body and has nothing to warn about", async () => {
    expect(await post(testApp.baseUrl, "/typed", { nickname: "adalovelace" })).toBe(201);
    expect(await post(testApp.baseUrl, "/typed", { nickname: "ab" })).toBe(400);

    expect(logged("EXP2001")).toEqual([]);
    expect(logged("EXP3001")).toEqual([]);
    expect(logged("EXP3002")).toEqual([]);
  });

  it("accepts an invalid body when the type was not emitted, and says so", async () => {
    expect(await post(testApp.baseUrl, "/untyped", { nickname: "ab" })).toBe(201);

    expect(logged("EXP3001")).toEqual([
      [
        "Validation is on, but the type of @body() in UntypedController.create is unknown at runtime, so its rules are not applied.",
        "  Why: this build emitted no decorator metadata (design:paramtypes). tsx and esbuild never emit it; tsc does when emitDecoratorMetadata is on. Every handler with a typed body is affected; this is reported once.",
        "  Fix: name the schema in the decorator, @validatedBody(YourDto), which does not depend on emitted metadata, or run a build that emits it.",
        "  Code: EXP3001",
      ].join("\n"),
    ]);
  });

  it("says it once", async () => {
    await post(testApp.baseUrl, "/untyped", { nickname: "ab" });

    expect(logged("EXP3001")).toHaveLength(1);
  });

  it("validates without emitted metadata when the decorator names the schema", async () => {
    expect(await post(testApp.baseUrl, "/explicit", { nickname: "adalovelace" })).toBe(201);
    expect(await post(testApp.baseUrl, "/explicit", { nickname: "ab" })).toBe(400);

    expect(logged("EXP3001")).toHaveLength(1);
  });
});
