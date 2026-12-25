// An error answer is JSON and says so, whatever type the handler had set for
// the answer it did not send. Real applications, asked over HTTP.

import "reflect-metadata";
import {
  AppError,
  BaseExceptionFilter,
  Catch,
  createTestApp,
  CreateModule,
  EXCEPTION_FILTER_METADATA_KEY,
  Logger,
  UseFilters,
  type ExceptionContext,
  type TestAppResult,
} from "@expressots/core";
import type { Response } from "express";
import { AppExpress } from "./application-express";
import { controller, Get, response } from "./express-utils/decorators";

const JSON_TYPE = "application/json; charset=utf-8";
const PROBLEM_TYPE = "application/problem+json; charset=utf-8";

/** What a handler can have set, by the name it has in the path of a request. */
const types: Record<string, string | Array<string> | undefined> = {
  none: undefined,
  html: "text/html",
  list: ["text/html", "text/plain"],
  "list-of-one": ["text/html"],
  "empty-list": [],
  empty: "",
  "json-api": "application/vnd.api+json",
  "json-with-parameter": "Application/JSON; charset=utf-8",
  "json-lines": "application/x-ndjson",
};
const notJson = ["html", "list", "list-of-one", "empty-list", "empty"];

function setType(res: Response): void {
  const type = types[res.req.params.type as string];
  if (type !== undefined) res.setHeader("Content-Type", type);
}

class FilteredError extends Error {}
class TypedByFilter extends Error {}

@Catch(FilteredError)
class HelperFilter extends BaseExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    this.sendErrorResponse(context, 422, { message: "refused" });
  }
}

@Catch(TypedByFilter)
class TypedFilter extends BaseExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    context.response.type("application/vnd.api+json");
    this.sendErrorResponse(context, 422, { errors: [] });
  }
}

@controller("/")
class FailingController {
  @Get("/app-error/:type") appError(@response() res: Response): never {
    setType(res);
    throw new AppError("Already there", 409);
  }
  @Get("/error/:type") error(@response() res: Response): never {
    setType(res);
    throw new Error("not for the client");
  }
  @Get("/filtered/:type") @UseFilters(HelperFilter) filtered(@response() res: Response): never {
    setType(res);
    throw new FilteredError();
  }
  @Get("/typed/:type") @UseFilters(TypedFilter) typed(@response() res: Response): never {
    setType(res);
    throw new TypedByFilter();
  }
  @Get("/sent/:type") sent(@response() res: Response): void {
    setType(res);
    res.send("<p>sent by the handler</p>");
  }
}

let app: TestAppResult;

async function start(errors: {
  enableExceptionFilters?: boolean;
  problemJson?: boolean;
}): Promise<void> {
  class FailingApp extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([FailingController])]);
    globalConfiguration(): void {
      void this.modules;
    }
    async configureServices(): Promise<void> {
      this.Middleware.setErrorHandler(errors);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  app = await createTestApp(FailingApp, { autoCleanup: false });
}

async function ask(path: string) {
  const answer = await fetch(`${app.baseUrl}${path}`);
  return {
    status: answer.status,
    type: answer.headers.get("content-type"),
    text: await answer.text(),
  };
}

beforeAll(() => {
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});
afterAll(() => jest.restoreAllMocks());

/** The members of a problem document that are the same for every request. */
function problem(text: string): Record<string, unknown> {
  const body = JSON.parse(text) as Record<string, unknown>;
  for (const member of ["timestamp", "instance", "stack"]) delete body[member];
  return body;
}

const CONFLICT = { status: 409, text: '{"code":409,"error":"Already there"}' };
const UNEXPECTED = { status: 500, text: '{"code":500,"error":"An unexpected error occurred."}' };

const filtersKey = EXCEPTION_FILTER_METADATA_KEY.exceptionFilter;
const declared = Reflect.getMetadata(filtersKey, Reflect) as Array<unknown>;

describe.each([
  ["the default error handler", {}, declared],
  ["exception filters of which none fits", { enableExceptionFilters: true }, []],
])("an error answered by %s", (_name, errors, filters) => {
  beforeAll(async () => {
    Reflect.defineMetadata(filtersKey, filters, Reflect);
    await start(errors);
  });
  afterAll(async () => {
    Reflect.defineMetadata(filtersKey, declared, Reflect);
    await app.cleanup();
  });

  it.each(["none", ...notJson])("is JSON after the type %s", async (type) => {
    expect(await ask(`/app-error/${type}`)).toEqual({ ...CONFLICT, type: JSON_TYPE });
    expect(await ask(`/error/${type}`)).toEqual({ ...UNEXPECTED, type: JSON_TYPE });
  });

  it("keeps a JSON type that was set", async () => {
    const type = "application/vnd.api+json; charset=utf-8";
    expect(await ask("/app-error/json-api")).toEqual({ ...CONFLICT, type });
    expect(await ask("/error/json-api")).toEqual({ ...UNEXPECTED, type });
  });

  it("leaves what a handler sends as it is", async () => {
    expect(await ask("/sent/html")).toEqual({
      status: 200,
      type: "text/html; charset=utf-8",
      text: "<p>sent by the handler</p>",
    });
  });
});

describe.each([
  ["exception filters", { enableExceptionFilters: true }],
  ["problemJson", { problemJson: true }],
  ["problemJson and exception filters", { problemJson: true, enableExceptionFilters: true }],
])("an error answered with %s", (_name, errors) => {
  beforeAll(() => start(errors));
  afterAll(() => app.cleanup());

  it.each(["none", ...notJson])("is a problem document after the type %s", async (type) => {
    for (const [path, status] of [
      ["app-error", 409],
      ["error", 500],
    ] as const) {
      const answer = await ask(`/${path}/${type}`);
      expect(answer).toMatchObject({ status, type: PROBLEM_TYPE });
      const untyped = await ask(`/${path}/none`);
      expect(problem(answer.text)).toEqual(problem(untyped.text));
      expect(problem(answer.text)).toMatchObject({ status });
    }
    expect((await ask(`/app-error/${type}`)).text).toContain("Already there");
  });
});

describe("sendErrorResponse() of an exception filter", () => {
  beforeAll(() => start({ enableExceptionFilters: true }));
  afterAll(() => app.cleanup());

  it.each([
    ...["none"].map((type) => [type, PROBLEM_TYPE]),
    ...[...notJson, "json-lines"].map((type) => [type, JSON_TYPE]),
    ["json-api", "application/vnd.api+json; charset=utf-8"],
    ["json-with-parameter", JSON_TYPE],
  ])("after the type %s, sends %s", async (type, expected) => {
    expect(await ask(`/filtered/${type}`)).toEqual({
      status: 422,
      type: expected,
      text: '{"message":"refused"}',
    });
  });

  it.each(["none", ...notJson])("keeps a JSON type the filter set, after %s", async (type) => {
    expect(await ask(`/typed/${type}`)).toEqual({
      status: 422,
      type: "application/vnd.api+json; charset=utf-8",
      text: '{"errors":[]}',
    });
  });
});
