// A schema named in a decorator is applied, whatever library built it.
//
// Three things went wrong here before 4.4, each of them silently:
//
// - A zod or yup object schema was taken for the decorator's options,
//   because both have a `partial` method and the decorator told options
//   apart by `"partial" in value`. No schema was recorded.
// - Only the class-validator adapter was registered by default, so a zod
//   or yup schema found no adapter and the value passed.
// - Without `this.Middleware.addValidation()` the decorators did nothing.
//
// Real applications are started and sent requests over HTTP.

import "reflect-metadata";
import { createTestApp, CreateModule, Logger, type TestAppResult } from "@expressots/core";
import { IsString, MinLength, Validate, ValidatorConstraint } from "class-validator";
import * as yup from "yup";
import { z } from "zod";
import { AppExpress } from "./application-express";
import { body, controller, Get, Post } from "./express-utils/decorators";
import {
  validatedBody,
  validatedParam,
  validatedQuery,
} from "./express-utils/validation-decorators";

const ZodUser = z.object({ nickname: z.string().min(5) });
const YupUser = yup.object({ nickname: yup.string().min(5).required() });
const ZodPage = z.object({ page: z.coerce.number().int().min(1) });

class ClassUser {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

/** A class nobody has given rules yet. */
class DraftUser {
  nickname!: string;
}

/** What a rule that asks a database gets when that is down. */
const lookUp = (): never => {
  throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.7:5432"), { code: "ECONNREFUSED" });
};
@ValidatorConstraint()
class IsFree {
  validate(): boolean {
    return lookUp();
  }
}
class TakenUser {
  @Validate(IsFree)
  nickname!: string;
}

/** A schema from a library the framework has no adapter for. */
const unknownLibrarySchema = { validateAgainst: () => true, describe: () => "user" };

@controller("/users")
class UserController {
  @Post("/zod") zod(@validatedBody(ZodUser) dto: z.infer<typeof ZodUser>): { saved: string } {
    return { saved: dto.nickname };
  }

  @Post("/yup") yup(@validatedBody(YupUser) dto: yup.InferType<typeof YupUser>): {
    saved: string;
  } {
    return { saved: dto.nickname };
  }

  @Post("/class") viaClass(@validatedBody(ClassUser) dto: ClassUser): { saved: string } {
    return { saved: dto.nickname };
  }

  @Post("/broken/zod") brokenZod(
    @validatedBody(z.object({ nickname: z.string().refine(lookUp) })) dto: unknown,
  ): unknown {
    return dto;
  }

  @Post("/broken/yup") brokenYup(
    @validatedBody(yup.object({ nickname: yup.string().test("free", "taken", lookUp) }))
    dto: unknown,
  ): unknown {
    return dto;
  }

  @Post("/broken/class") brokenClass(@validatedBody(TakenUser) dto: TakenUser): unknown {
    return dto;
  }

  @Post("/partial") partial(@validatedBody(ClassUser, { partial: true }) dto: Partial<ClassUser>): {
    saved: string | null;
  } {
    return { saved: dto.nickname ?? null };
  }

  @Get("/page") page(@validatedQuery(ZodPage) query: z.infer<typeof ZodPage>): { page: number } {
    return { page: query.page };
  }

  @Get("/:id") byId(@validatedParam("id", z.string().regex(/^\d+$/)) id: string): { id: string } {
    return { id };
  }

  @Post("/draft") draft(@validatedBody(DraftUser) dto: DraftUser): { saved: string } {
    return { saved: dto.nickname };
  }

  @Post("/unknown") unknown(@validatedBody(unknownLibrarySchema) dto: unknown): unknown {
    return dto;
  }

  @Post("/plain") plain(@body() dto: { nickname: string }): { saved: string } {
    return { saved: dto.nickname };
  }
}

function startWith(configure: (app: AppExpress) => void): Promise<TestAppResult> {
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([UserController])]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.parse();
      configure(this);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  return createTestApp(App, { autoCleanup: false });
}

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

async function send(baseUrl: string, path: string, payload?: unknown): Promise<Answer> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: payload === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

let logged: Array<string> = [];

beforeAll(() => {
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  jest
    .spyOn(Logger.prototype, "error")
    .mockImplementation((message: string, _module?: string, error?: unknown) => {
      logged.push(`${message}\n${(error as Error | undefined)?.message ?? ""}`);
    });
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe.each([
  ["with this.Middleware.addValidation()", (app: AppExpress) => app.Middleware.addValidation()],
  ["without it", () => undefined],
])("an application %s", (_name, configure) => {
  let app: TestAppResult;

  beforeAll(async () => {
    logged = [];
    app = await startWith(configure);
  });

  afterAll(async () => {
    await app.cleanup();
  });

  it.each(["zod", "yup", "class"])(
    "rejects a body that breaks its %s schema, naming the field",
    async (library) => {
      const answer = await send(app.baseUrl, `/users/${library}`, { nickname: "ab" });

      expect(answer.status).toBe(400);
      expect(answer.body.title).toBe("Validation Failed");
      const errors = answer.body.errors as Array<{ field: string }>;
      expect(errors.map((error) => error.field)).toEqual(["nickname"]);
    },
  );

  it.each(["zod", "yup", "class"])(
    "serves a body that satisfies its %s schema",
    async (library) => {
      const answer = await send(app.baseUrl, `/users/${library}`, { nickname: "adalovelace" });

      expect(answer.status).toBe(201);
      expect(answer.body).toEqual({ saved: "adalovelace" });
    },
  );

  it.each(["zod", "yup", "class"])(
    "keeps the text of an error with a code out of the answer in production, and logs it: %s",
    async (library) => {
      const environment = process.env.NODE_ENV;
      logged = [];
      process.env.NODE_ENV = "production";
      try {
        const answer = await send(app.baseUrl, `/users/broken/${library}`, { nickname: "ada" });

        expect(answer.status).toBe(400);
        expect(answer.body.errors).toEqual([
          expect.objectContaining({ message: "Validation failed unexpectedly" }),
        ]);
        expect(JSON.stringify(answer.body)).not.toContain("ECONNREFUSED");
        expect(logged).toEqual(["A validator threw an error\nconnect ECONNREFUSED 10.0.0.7:5432"]);
      } finally {
        process.env.NODE_ENV = environment;
      }
    },
  );

  it("still reads an options object as options", async () => {
    // partial: a missing property is allowed, a present one is still checked.
    expect((await send(app.baseUrl, "/users/partial", {})).status).toBe(201);
    expect((await send(app.baseUrl, "/users/partial", { nickname: "ab" })).status).toBe(400);
  });

  it("applies a schema to the query string, and passes on what the schema produced", async () => {
    expect((await send(app.baseUrl, "/users/page?page=0")).status).toBe(400);

    const answer = await send(app.baseUrl, "/users/page?page=3");
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ page: 3 });
  });

  it("applies a schema to one named route parameter", async () => {
    expect((await send(app.baseUrl, "/users/abc")).status).toBe(400);
    expect((await send(app.baseUrl, "/users/42")).body).toEqual({ id: "42" });
  });

  it("refuses a schema that no adapter can apply, and says which handler", async () => {
    const answer = await send(app.baseUrl, "/users/unknown", { anything: true });

    expect(answer.status).toBe(500);
    expect(answer.body.errorCode).toBe("EXP3004");
    expect(logged.join("\n")).toContain(
      "No validator can apply the schema given for the validated body of UserController.unknown.",
    );
    expect(logged.join("\n")).toContain(
      "this.Middleware.addValidation({ adapters: [YourAdapter] })",
    );
  });

  it("serves a class that declares no rules: there is nothing to apply", async () => {
    const answer = await send(app.baseUrl, "/users/draft", { nickname: "ab" });

    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({ saved: "ab" });
  });

  it("leaves a body with no schema alone", async () => {
    const answer = await send(app.baseUrl, "/users/plain", { nickname: "ab" });

    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({ saved: "ab" });
  });
});
