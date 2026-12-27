// Each parameter of a handler is validated for itself, over HTTP: by the
// schema its decorator names, or else by the rules of its type.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  devWarning,
  type TestAppResult,
  type ValidationConfig,
} from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import { z } from "zod";
import { AppExpress } from "./application-express";
import { body, controller, param, Post, query } from "./express-utils/decorators";
import {
  validatedBody,
  validatedParam,
  validatedQuery,
} from "./express-utils/validation-decorators";

jest.mock("@expressots/core", () => ({
  ...jest.requireActual("@expressots/core"),
  devWarning: jest.fn(),
}));

class PageDto {
  @IsString() @MinLength(2) page!: string;
}
class CreateDto {
  @IsString() @MinLength(5) nickname!: string;
}
class PlainDto {
  nickname!: string;
}
class IdDto {
  @IsString() @MinLength(4) id!: string;
}
const Id = z.string().regex(/^\d+$/);

@controller("/mixed")
class MixedController {
  @Post("/body") byBody(@validatedQuery(PageDto) got: PageDto, @body() dto: CreateDto) {
    return { got, dto, isDto: dto instanceof CreateDto };
  }
  @Post("/query/:id") byQuery(@query() got: PageDto, @validatedParam("id", Id) id: string) {
    return { got, id };
  }
  @Post("/own") own(@validatedBody(PlainDto) dto: CreateDto, @query() got: PageDto) {
    return { dto, got };
  }
  @Post("/typed/:id") typed(@validatedQuery(PageDto) got: PageDto, @param() at: IdDto) {
    return { got, at };
  }
  @Post("/unnamed/:id") unnamed(@param() at: IdDto) {
    return { at };
  }
  @Post("/loose/:id") loose(
    @validatedParam("id", Id) id: string,
    @validatedBody("nickname") name: string,
    @param("id") again: number,
    @query() got: Record<string, string>,
    @body() dto: PlainDto,
  ) {
    return { id, name, again, got, dto };
  }
}

// As a build without decorator metadata (tsx, esbuild) leaves it.
@controller("/untyped")
class UntypedController {
  @Post("/open") open(@validatedQuery(PageDto) got: PageDto, @body() dto: CreateDto) {
    return { got, dto };
  }
  @Post("/closed") closed(@query() got: PageDto, @validatedBody(CreateDto) dto: CreateDto) {
    return { got, dto };
  }
}
Reflect.deleteMetadata("design:paramtypes", UntypedController.prototype, "open");
Reflect.deleteMetadata("design:paramtypes", UntypedController.prototype, "closed");

function start(validation?: ValidationConfig): Promise<TestAppResult> {
  class MixedApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([MixedController, UntypedController]),
    ]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.parse();
      if (validation) this.Middleware.addValidation(validation);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  return createTestApp(MixedApp, { autoCleanup: false });
}

const good = { nickname: "grace" };
const bad = { nickname: "ab" };

let app: TestAppResult;
afterEach(() => app.cleanup());

async function send(path: string, payload: unknown) {
  const response = await fetch(app.baseUrl + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text) as Record<string, unknown> };
}
const status = async (path: string, payload: unknown) => (await send(path, payload)).status;

describe("with addValidation()", () => {
  beforeEach(async () => {
    app = await start({ smartDetection: false });
  });

  it("validates the body beside a query that names its schema", async () => {
    expect(await status("/mixed/body?page=10", bad)).toBe(400);
    expect(await status("/mixed/body?page=1", good)).toBe(400);

    const both = await send("/mixed/body?page=1", bad);
    expect(both.text).toContain("page");
    expect(both.text).toContain("nickname");

    const { json } = await send("/mixed/body?page=10", good);
    expect(json).toEqual({ got: { page: "10" }, dto: good, isDto: false });
  });

  it("validates the query beside a path parameter that names its schema", async () => {
    expect(await status("/mixed/query/7?page=1", {})).toBe(400);
    expect(await status("/mixed/query/x?page=10", {})).toBe(400);
    expect((await send("/mixed/query/7?page=10", {})).json).toEqual({
      got: { page: "10" },
      id: "7",
    });
  });

  it("applies the schema a parameter names, and not the rules of its type too", async () => {
    expect(await status("/mixed/own?page=10", bad)).toBe(201);
    expect(await status("/mixed/own?page=1", bad)).toBe(400);
  });

  it("leaves types without rules as they arrive", async () => {
    expect((await send("/mixed/loose/7?a=b", bad)).json).toEqual({
      id: "7",
      name: bad,
      again: "7",
      got: { a: "b" },
      dto: bad,
    });
  });

  it("gives the same answers at each request", async () => {
    for (let sent = 0; sent < 3; sent++) {
      expect(await status("/mixed/body?page=10", bad)).toBe(400);
      expect(await status("/mixed/body?page=10", good)).toBe(201);
    }
  });

  it("says when no type is known for a body that nothing validates", async () => {
    // What was said at the start is not looked at here.
    (devWarning as jest.Mock).mockClear();
    const summaries = () =>
      (devWarning as jest.Mock).mock.calls
        .filter(([code]) => code === "EXP3001")
        .map(([, describe]) => describe().summary as string);

    expect(await status("/untyped/closed", good)).toBe(201);
    expect(summaries()).toEqual([]);
    expect(await status("/untyped/open?page=10", bad)).toBe(201);
    expect(summaries()).toEqual([
      expect.stringContaining("the type of @body() in UntypedController.open is unknown"),
    ]);
  });
});

describe("with smart detection, which reads names such as id and email", () => {
  beforeEach(async () => {
    app = await start({});
  });

  it("applies the rules of a type beside a named schema, and nothing more", async () => {
    expect((await send("/mixed/typed/abcd?page=10", {})).json).toEqual({
      got: { page: "10" },
      at: { id: "abcd" },
    });
    expect(await status("/mixed/typed/abc?page=10", {})).toBe(400);
  });

  it("is used for a named schema, and for a handler that names none", async () => {
    expect(await status("/mixed/typed/abcd?page=10&email=x", {})).toBe(400);
    expect(await status("/mixed/unnamed/abcd", {})).toBe(400);
    expect(await status("/mixed/unnamed/1234", {})).toBe(201);
  });
});

it.each<[string, ValidationConfig | undefined]>([
  ["with autoDetection: false", { autoDetection: false, smartDetection: false }],
  ["without addValidation()", undefined],
])("%s only the named schemas are applied", async (_name, validation) => {
  app = await start(validation);

  expect(await status("/mixed/body?page=10", bad)).toBe(201);
  expect(await status("/mixed/body?page=1", good)).toBe(400);
});
