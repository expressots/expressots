// Every request is answered to its end, and a refusal says no more than it
// must: what a client receives when an answer fails halfway, when a guard
// refuses, when a body or a path cannot be read, and when a handler throws a
// value Express has a meaning of its own for.
//
// Real applications are started and sent requests over HTTP. What the
// framework's filters answer otherwise is in error-answers.spec.ts.

import "reflect-metadata";
import { get } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  AppContainer,
  AppError,
  Catch,
  createTestApp,
  CreateModule,
  EXCEPTION_FILTER_METADATA_KEY,
  getRouteRegistry,
  GuardResult,
  injectable,
  Logger,
  RequireOwnership,
  RequirePermissions,
  RequirePolicy,
  RequireRoles,
  UseGuards,
  UseInterceptors,
  combineGuards,
  RequireRole,
  type CallHandler,
  type ExceptionContext,
  type ExecutionContext,
  type IExceptionFilter,
  type IGuard,
  type IInterceptor,
  type TestAppResult,
} from "@expressots/core";
import express, { type NextFunction, type Request, type Response } from "express";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { body, controller, Get, next, param, Post, response } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { when } from "./express-utils/conditional-middleware";
import { combine } from "./express-utils/middleware-composition";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { setupInterceptorsForExpress } from "./express-utils/setup-interceptors";

type Handle = (error: Error, context: ExceptionContext) => void | Promise<void>;

/** Words that may reach the log and never the client. */
const ROLE = "vault-keeper";
const PERMISSION = "vault:open";
const REASON = "ledger table is locked";
const SENT = "s3cret";

/** What the application's filter was asked about, and what it does. */
let asked: Array<unknown> = [];
let handle: Handle | undefined;

const later = (ms = 5) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/**
 * When a client here gives up. It decides nothing on the way: an answer that
 * ends is reported at its end, however slow the machine. It is below the
 * minute after which the framework ends a quiet answer, so one that is ended
 * only then is "left open", and below Jest's limit, so the test can say it.
 */
const GIVE_UP = 20_000;
jest.setTimeout(GIVE_UP + 10_000);
const LONG = "x".repeat(8 * 1024 * 1024);
/** Pieces that take a while to send, one after another. */
async function* slowly(): AsyncGenerator<string> {
  for (const piece of ["one ", "two ", "three"]) {
    await later(40);
    yield piece;
  }
}

async function* failing(): AsyncGenerator<string> {
  yield "half";
  await later(30);
  throw new Error("the source failed");
}

/** Fails once the handler has answered, or has begun to. */
@injectable()
class FailingAfter implements IInterceptor {
  async intercept<T>(_context: ExecutionContext, handler: CallHandler<T>): Promise<T> {
    await handler.handle();
    throw new Error("the interceptor failed");
  }
}

/** Gives up while the handler goes on, as a timeout does. */
@injectable()
class GivingUp implements IInterceptor {
  async intercept<T>(_context: ExecutionContext, handler: CallHandler<T>): Promise<T> {
    void handler.handle();
    await later(20);
    throw new AppError("Request timed out", 408);
  }
}

@injectable()
class ThrowingUndefined implements IInterceptor {
  async intercept<T>(): Promise<T> {
    throw undefined;
  }
}

@controller("/answers")
class AnswersController {
  @Get("/half") half(@response() res: Response): never {
    res.write("half");
    throw new TypeError("too late");
  }
  @Get("/half-later") async halfLater(@response() res: Response): Promise<never> {
    res.write("half");
    await later();
    throw new TypeError("too late");
  }
  @Get("/half-stream") async halfStream(@response() res: Response): Promise<void> {
    for await (const piece of slowly()) {
      res.write(piece);
      if (piece === "two ") throw new Error("the source failed");
    }
  }
  @Get("/half-pipe") halfPipe(@response() res: Response, @next() go: NextFunction): void {
    res.type("text").write("zero ");
    const source = Readable.from(failing());
    source.on("error", go).pipe(res);
  }
  @Get("/half-interceptor")
  @UseInterceptors(FailingAfter)
  halfInterceptor(@response() res: Response): void {
    res.write("half");
  }
  @Get("/whole") whole(@response() res: Response): never {
    res.type("text").send(LONG);
    throw new Error("after the answer");
  }
  @Get("/whole-later") wholeLater(@response() res: Response): never {
    // As compression and sessions do: the end comes after a while.
    const end = res.end;
    res.end = function (this: Response, piece: string) {
      this.write(piece);
      setTimeout(() => end.call(this, "", "utf8"), 50);
      return this;
    } as Response["end"];
    res.type("text").send(LONG);
    throw new Error("after the answer");
  }
  @Get("/half-later-end") halfLaterEnd(@response() res: Response): never {
    const end = res.end;
    res.end = function (this: Response, ...rest: Parameters<Response["end"]>) {
      return end.apply(this, rest);
    } as Response["end"];
    res.write("half");
    throw new Error("too late");
  }
  @Get("/stream-interceptor")
  @UseInterceptors(FailingAfter)
  streamInterceptor(@response() res: Response): void {
    this.stream(res);
  }
  @Get("/whole-interceptor")
  @UseInterceptors(FailingAfter)
  wholeInterceptor(@response() res: Response): void {
    res.type("text").send(LONG);
  }
  @Get("/stream") stream(@response() res: Response): void {
    res.type("text").write("zero ");
    Readable.from(slowly()).pipe(res);
  }
  @Get("/slow")
  @UseInterceptors(GivingUp)
  async slow(@response() res: Response): Promise<void> {
    res.type("text").write("zero ");
    for await (const piece of slowly()) res.write(piece);
    res.end();
  }
  @Get("/slow-stream")
  @UseInterceptors(GivingUp)
  slowStream(@response() res: Response): Promise<void> {
    res.type("text").write("zero ");
    return pipeline(Readable.from(slowly()), res);
  }
  @Get("/slow-half")
  @UseInterceptors(GivingUp)
  async slowHalf(@response() res: Response): Promise<never> {
    res.write("half");
    await later(60);
    throw new Error("too late");
  }
  @Get("/stuck")
  @UseInterceptors(GivingUp)
  stuck(@response() res: Response): Promise<void> {
    res.write("half");
    return new Promise(() => undefined);
  }
  @Get("/unexpected") unexpected(): never {
    throw new Error("nothing is out yet");
  }
}

const own: IGuard = {
  canActivate: async () => GuardResult.deny(AppError.forbidden("Members only, ask Ada")),
};

@controller("/refusals")
class RefusingController {
  @Get("/role") @RequireRoles(ROLE) role(): void {}
  @Get("/permission") @RequirePermissions(PERMISSION) permission(): void {}
  @Get("/policy") @UseGuards(RequirePolicy(() => false)) policy(): void {}
  @Get("/policy-error")
  @UseGuards(
    RequirePolicy(() => {
      throw new Error(REASON);
    }),
  )
  policyError(): void {}
  @Get("/combined") @UseGuards(combineGuards(RequireRole(ROLE))) combined(): void {}
  @Get("/owner/:id") @RequireOwnership() owner(@param("id") id: string): string {
    return id;
  }
  @Get("/own") @UseGuards(own) own(): void {}
}

const everybody: IGuard = { canActivate: async () => true };
const goesOn = (_req: Request, _res: Response, go: NextFunction): void => go("route");
const throwsUndefined = (): never => {
  throw undefined;
};
const rejectsUndefined = async (): Promise<never> => {
  throw undefined;
};

@controller("/values")
class ValuesController {
  @Post("/body") body(@body() sent: unknown): unknown {
    return sent;
  }
  @Get("/users/:id") user(@param("id") id: string): unknown {
    return { id };
  }
  @Get("/undefined") undefined(): never {
    throw undefined;
  }
  @Get("/undefined-later") async undefinedLater(): Promise<never> {
    throw undefined;
  }
  @Get("/null") null(): never {
    throw null;
  }
  @Get("/route") route(): never {
    throw "route";
  }
  @Get("/router") async router(): Promise<never> {
    throw "router";
  }
  @Get("/textless") @UseGuards(everybody) textless(): never {
    throw Object.create(null);
  }
  @Get("/interceptor") @UseInterceptors(ThrowingUndefined) interceptor(): string {
    return "reached";
  }
  @Get("/middleware", combine(throwsUndefined)) middleware(): string {
    return "reached";
  }
  @Get("/middleware-later", combine(rejectsUndefined)) middlewareLater(): string {
    return "reached";
  }
  @Get("/conditional", when(() => true, rejectsUndefined)) conditional(): string {
    return "reached";
  }
  @Get("/condition", when(throwsUndefined, goesOn)) condition(): string {
    return "reached";
  }
  @Get("/passed-on-conditional", when(() => true, goesOn)) skippedConditional(): string {
    return "skipped";
  }
  @Get("/passed-on", goesOn) skipped(): string {
    return "skipped";
  }
  @Get("/passed-on-combined", combine(goesOn)) skippedCombined(): string {
    return "skipped";
  }
  @Get("/passed-on-inside") inside(@next() go: NextFunction): void {
    go("route");
  }
}

/** Another route of the same path, which `next("route")` goes on to. */
@controller("/values")
class NextController {
  @Get("/passed-on") passedOn(): unknown {
    return { from: "the next route" };
  }
  @Get("/passed-on-combined") combined(): unknown {
    return { from: "the next route" };
  }
  @Get("/passed-on-conditional") conditional(): unknown {
    return { from: "the next route" };
  }
}

/** Signs everybody in, without a role, a permission or a resource. */
@injectable()
class NobodyAuthProvider implements AuthProvider {
  async getUser() {
    return {
      details: { id: "7" },
      isAuthenticated: async () => true,
      isInRole: async () => false,
      isResourceOwner: async () => false,
      hasPermission: async () => false,
    };
  }
}

interface ErrorOptions {
  enableExceptionFilters?: boolean;
  problemJson?: boolean;
  showStackTrace?: boolean;
}
const filtersOn: ErrorOptions = { enableExceptionFilters: true };
const problems: ErrorOptions = { enableExceptionFilters: true, problemJson: true };
const withFilters: Array<[string, ErrorOptions]> = [
  ["exception filters", filtersOn],
  ["exception filters and problemJson", problems],
];
const everyHandler: Array<[string, ErrorOptions | undefined]> = [
  ["no error handler", undefined],
  ["setErrorHandler()", {}],
  ["problemJson", { problemJson: true }],
  ...withFilters,
];

const running: Array<TestAppResult> = [];
let expressApp: express.Express;

/** What the environment decides is read when a request fails. */
function inEnvironment(env: string): void {
  process.env.NODE_ENV = env;
  expressApp.set("env", env);
}

async function start(errors?: ErrorOptions): Promise<string> {
  class CompleteApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([AnswersController, RefusingController, ValuesController, NextController]),
    ]) as AppContainer;
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      const container = this.modules.Container;
      setupAuthorizationForExpress(container, {}, this.Middleware, NobodyAuthProvider);
      setupInterceptorsForExpress(container);
      this.Middleware.add(express.json());
      this.Middleware.add(express.urlencoded({ extended: true }));
      if (errors) this.Middleware.setErrorHandler(errors);
    }
    async postServerInitialization(): Promise<void> {
      expressApp = (this as unknown as { app: express.Express }).app;
    }
    async serverShutdown(): Promise<void> {}
  }
  const testApp = await createTestApp(CompleteApp, { autoCleanup: false });
  running.push(testApp);
  return testApp.baseUrl as string;
}

async function send(baseUrl: string, path: string, init?: RequestInit) {
  const answer = await fetch(`${baseUrl}${path}`, {
    signal: AbortSignal.timeout(GIVE_UP),
    ...init,
  });
  const text = await answer.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Not JSON: the caller looks at `text`.
  }
  const type = (answer.headers.get("content-type") ?? "").split(";")[0];
  return { status: answer.status, type, text, body: parsed };
}

/** How the answer to a request came to its end. */
function endOf(baseUrl: string, path: string): Promise<{ end: string; text: string }> {
  return new Promise((resolve) => {
    let text = "";
    const request = get(`${baseUrl}${path}`, { agent: false }, (res) => {
      res.setEncoding("utf8").on("data", (piece: string) => (text += piece));
      res.on("end", () => done("complete"));
      res.on("error", () => done("cut off"));
    });
    const timer = setTimeout(() => done("left open"), GIVE_UP);
    request.on("error", () => done("no answer"));
    function done(end: string): void {
      clearTimeout(timer);
      resolve({ end, text });
      request.destroy();
    }
  });
}

const key = EXCEPTION_FILTER_METADATA_KEY.exceptionFilter;
const declared = Reflect.getMetadata(key, Reflect) as Array<unknown>;
const environment = process.env.NODE_ENV;
let logged: Array<{ level: string; message: string }> = [];
const logOf = (text: string) => logged.filter(({ message }) => message.includes(text));

/** A filter for the whole application, as a file of it would declare one. */
function applicationFilter(does?: Handle): void {
  handle = does;
  class ApplicationFilter implements IExceptionFilter {
    catch(error: Error, context: ExceptionContext): void | Promise<void> {
      asked.push(error);
      return handle?.(error, context);
    }
  }
  Catch()(ApplicationFilter);
}

/** Lets the minute an answer may be quiet for pass sooner. */
function minutePassesIn(ms: number): void {
  const every = global.setInterval;
  jest
    .spyOn(global, "setInterval")
    .mockImplementation(((does: () => void, after: number) =>
      every(does, after === 60_000 ? ms : after)) as typeof setInterval);
}

beforeEach(() => {
  asked = [];
  handle = undefined;
  logged = [];
  Reflect.defineMetadata(key, declared, Reflect);
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation((...line: Array<unknown>) => {
      logged.push({ level, message: String(line[0]) });
    });
  }
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  process.env.NODE_ENV = environment;
  await Promise.all(running.splice(0).map((testApp) => testApp.cleanup()));
  jest.restoreAllMocks();
});

describe.each(everyHandler)("an answer that fails halfway, with %s", (_name, errors) => {
  it.each(["/half", "/half-later", "/half-stream", "/half-pipe", "/half-interceptor"])(
    "is ended: %s",
    async (path) => {
      const baseUrl = await start(errors);
      expect((await endOf(baseUrl, `/answers${path}`)).end).toBe("cut off");
      // The application goes on answering.
      expect((await send(baseUrl, "/values/users/7")).body).toEqual({ id: "7" });
    },
  );
});

describe.each(withFilters)("an answer that fails halfway, with a filter and %s", (_n, errors) => {
  const ways: Array<[string, Handle | undefined]> = [
    ["sends nothing", undefined],
    ["waits and sends nothing", () => later()],
    [
      "throws",
      () => {
        throw new Error("the filter failed");
      },
    ],
    [
      "tries to answer",
      (_error, { response: res }) => {
        res.status(500).json({ late: true });
      },
    ],
    ["calls next()", (_error, context) => context.next()],
    ["calls next(error)", (error, context) => context.next(error)],
    [
      "calls next() twice",
      (error, context) => {
        context.next();
        context.next(error);
      },
    ],
  ];

  it.each(ways)("is told to the filter once, and ended when it %s", async (_way, does) => {
    applicationFilter(does);
    const baseUrl = await start(errors);
    expect(await endOf(baseUrl, "/answers/half")).toEqual({ end: "cut off", text: "half" });
    expect(asked).toEqual([expect.objectContaining({ message: "too late" })]);
  });

  it("is left to a filter that ends it itself", async () => {
    applicationFilter((_error, { response: res }) => void res.end(", and the rest"));
    const baseUrl = await start(errors);
    expect(await endOf(baseUrl, "/answers/half")).toEqual({
      end: "complete",
      text: "half, and the rest",
    });
  });
});

describe.each(withFilters)("an answer a filter began, with %s", (_name, errors) => {
  it.each<[string, Handle]>([
    [
      "throws",
      (_error, { response: res }) => {
        res.write("half");
        throw new Error("the filter failed");
      },
    ],
    [
      "calls next()",
      (_error, context) => {
        context.response.write("half");
        context.next();
      },
    ],
  ])("is ended when the filter then %s", async (_way, does) => {
    applicationFilter(does);
    const baseUrl = await start(errors);
    expect((await endOf(baseUrl, "/answers/unexpected")).end).toBe("cut off");
  });

  it("is ended when nothing more is sent", async () => {
    minutePassesIn(50);
    applicationFilter((_error, { response: res }) => void res.write("half"));
    const baseUrl = await start(errors);
    expect(await endOf(baseUrl, "/answers/unexpected")).toEqual({ end: "cut off", text: "half" });
  });

  it("is sent whole while the filter goes on sending it", async () => {
    minutePassesIn(100);
    applicationFilter((_error, { response: res }) => {
      res.status(503).type("text").write("zero ");
      Readable.from(slowly()).pipe(res);
    });
    const baseUrl = await start(errors);
    expect(await endOf(baseUrl, "/answers/unexpected")).toEqual({
      end: "complete",
      text: "zero one two three",
    });
  });
});

describe.each(withFilters)("an answer on its way, with %s", (_name, errors) => {
  it.each(["/whole", "/whole-later", "/whole-interceptor"])(
    "is not cut off by a later error: %s",
    async (path) => {
      applicationFilter();
      const baseUrl = await start(errors);
      const { end, text } = await endOf(baseUrl, `/answers${path}`);
      expect([end, text.length]).toEqual(["complete", LONG.length]);
      expect(asked).toHaveLength(1);
    },
  );

  it.each(["/stream", "/stream-interceptor", "/slow", "/slow-stream"])(
    "is not cut off on its way: %s",
    async (path) => {
      minutePassesIn(100);
      applicationFilter();
      const baseUrl = await start(errors);
      expect(await endOf(baseUrl, `/answers${path}`)).toEqual({
        end: "complete",
        text: "zero one two three",
      });
      expect(asked).toHaveLength(path === "/stream" ? 0 : 1);
    },
  );

  it("is ended a little later when a middleware ends it, and it was half", async () => {
    const baseUrl = await start(errors);
    expect((await endOf(baseUrl, "/answers/half-later-end")).end).toBe("cut off");
  });

  it("is ended when the handler that outlived its interceptor fails", async () => {
    const baseUrl = await start(errors);
    expect((await endOf(baseUrl, "/answers/slow-half")).end).toBe("cut off");
  });

  it("is ended when the handler that outlived its interceptor is stuck", async () => {
    minutePassesIn(50);
    const baseUrl = await start(errors);
    expect((await endOf(baseUrl, "/answers/stuck")).end).toBe("cut off");
  });
});

describe.each(everyHandler)("a refusal of the framework's guards, with %s", (_name, errors) => {
  it.each<[string, string, string, string]>([
    ["/role", ROLE, "warn", `RoleGuard refused GET /refusals/role: requires one of: ${ROLE}`],
    ["/combined", ROLE, "warn", "requires one of"],
    ["/permission", PERMISSION, "warn", `missing permission: ${PERMISSION}`],
    ["/policy", "policy", "warn", "the policy did not allow it"],
    ["/policy-error", REASON, "error", `the policy threw: Error: ${REASON}`],
    ["/owner/41", "owner", "warn", "not the owner of the resource in 'id'"],
  ])("says no more than Access denied, and logs why: %s", async (path, word, level, line) => {
    const baseUrl = await start(errors && { ...errors, showStackTrace: true });
    for (const env of ["production", "test"]) {
      inEnvironment(env);
      logged = [];
      const answer = await send(baseUrl, `/refusals${path}`);
      expect(answer.status).toBe(403);
      if (answer.type !== "text/html") {
        const { title, detail, error } = answer.body;
        expect([title, detail, error]).toContain("Access denied");
      }
      // The stack names the guard, outside production alone.
      const [first] = answer.text.split('"stack"');
      expect(first.split(`/refusals${path}`).join("")).not.toContain(word);
      expect(answer.text).not.toMatch(new RegExp(`${ROLE}|${PERMISSION}|${REASON}`));
      expect(logOf(line).map((entry) => entry.level)).toEqual([level]);
    }
  });
});

describe("a refusal of the application's own guard", () => {
  it("keeps the text it gives", async () => {
    const baseUrl = await start({ problemJson: true });
    const answer = await send(baseUrl, "/refusals/own");
    expect(answer).toMatchObject({ status: 403, body: { detail: "Members only, ask Ada" } });
  });
});

const unread: Array<[string, number, RequestInit, RegExp]> = [
  [
    "broken JSON",
    400,
    { headers: { "content-type": "application/json" }, body: `{"password":"${SENT}",}` },
    /^The request body could not be parsed\. Send /,
  ],
  [
    "JSON that is not an object",
    400,
    { headers: { "content-type": "application/json" }, body: SENT },
    /^The request body could not be parsed\. Send /,
  ],
  [
    "an unknown charset",
    415,
    { headers: { "content-type": `application/json; charset=${SENT}` }, body: "{}" },
    /^The charset .* Send the body in UTF-8\.$/,
  ],
  [
    "an unknown encoding",
    415,
    {
      headers: { "content-type": "application/json", "content-encoding": SENT },
      body: "{}",
    },
    /^The Content-Encoding .* Send the body without compression\.$/,
  ],
];

describe.each(everyHandler)("a body that cannot be read, with %s", (_name, errors) => {
  it.each(unread)("is answered without a piece of it: %s", async (_what, status, init, says) => {
    const baseUrl = await start(errors && { ...errors, showStackTrace: true });
    for (const env of ["production", "test"]) {
      inEnvironment(env);
      const answer = await send(baseUrl, "/values/body", { method: "POST", ...init });
      expect(answer.text.toLowerCase()).not.toContain(SENT);
      if (errors?.problemJson) {
        expect(answer).toMatchObject({ status, type: "application/problem+json" });
        expect(answer.body.detail).toMatch(says);
      }
    }
  });
});

describe("a body the parser refuses without quoting it", () => {
  it("gets a text of its own", async () => {
    const baseUrl = await start({ problemJson: true });
    const answer = await send(baseUrl, "/values/body", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("x".repeat(200_000)),
    });
    expect(answer).toMatchObject({
      status: 413,
      body: { detail: expect.stringMatching(/too large\. Send a smaller body/) },
    });
  });
});

describe("a path parameter that cannot be decoded", () => {
  it.each<[string, ErrorOptions | undefined]>([
    ["no error handler", undefined],
    ["problemJson", { problemJson: true }],
    ...withFilters,
  ])("is a 400 problem document, with %s", async (_name, errors) => {
    const baseUrl = await start(errors && { ...errors, showStackTrace: true });
    for (const env of errors ? ["production", "test"] : ["test"]) {
      inEnvironment(env);
      const answer = await send(baseUrl, "/values/users/%zz");
      expect(answer).toMatchObject({
        status: 400,
        type: "application/problem+json",
        body: {
          type: "https://doc.expresso-ts.com/docs/errors/bad-request",
          title: "Bad Request",
          status: 400,
          detail: expect.stringMatching(/^The path could not be decoded\. Percent-encode /),
          instance: "/values/users/%zz",
        },
      });
      expect(answer.body).not.toHaveProperty("stack");
    }
  });

  it("is offered to the application's filter first", async () => {
    applicationFilter((_error, { response: res }) => void res.status(418).json({}));
    const baseUrl = await start(filtersOn);
    expect((await send(baseUrl, "/values/users/%zz")).status).toBe(418);
  });
});

describe.each(everyHandler)("a value Express reads as go on, with %s", (_name, errors) => {
  const thrown = ["/undefined", "/undefined-later", "/null", "/route", "/router", "/textless"];

  it.each([
    ...thrown,
    "/interceptor",
    "/middleware",
    "/middleware-later",
    "/conditional",
    "/condition",
  ])("is the 500 of any unexpected error when it is thrown: %s", async (path) => {
    const baseUrl = await start(errors);
    inEnvironment("production");
    const expected = await send(baseUrl, "/answers/unexpected");
    const answer = await send(baseUrl, `/values${path}`);

    const same = { timestamp: "", instance: "" };
    expect(answer).toMatchObject({ status: 500, type: expected.type });
    expect({ ...answer.body, ...same }).toEqual({ ...expected.body, ...same });
  });

  it.each(["/passed-on", "/passed-on-combined", "/passed-on-conditional"])(
    "goes on to the next route when a middleware passes it: %s",
    async (path) => {
      const baseUrl = await start(errors);
      expect(await send(baseUrl, `/values${path}`)).toMatchObject({
        status: 200,
        body: { from: "the next route" },
      });
    },
  );

  it("goes on when a handler passes it", async () => {
    const baseUrl = await start(errors);
    expect((await send(baseUrl, "/values/passed-on-inside")).status).toBe(404);
  });
});

describe("the routes a 404 suggests from", () => {
  it("are kept once, however often an application starts in the process", async () => {
    await start();
    const routes = getRouteRegistry().getAll().length;
    await start();
    expect(getRouteRegistry().getAll()).toHaveLength(routes);
  });
});

describe("a v4 application as the fallback of serve()", () => {
  it("ends what fails halfway, and refuses in the same words", () => {
    const source = `
import * as fs from "node:fs";
import { get } from "node:http";
import { AppExpress, controller, Get, param, response, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { CreateModule, RequireRoles } from "@expressots/core";
import { controller as v5Controller, createApp, createModule, GET } from "@expressots/core/next";
import { serve } from "@expressots/micro/node";

@controller("/old")
class OldController {
  @Get("/half") half(@response() res: any) { res.write("half"); throw new Error("too late"); }
  @Get("/role") @RequireRoles("${ROLE}") role() {}
  @Get("/users/:id") user(@param("id") id: string) { return { id }; }
  @Get("/undefined") undefined() { throw undefined; }
}
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([OldController])]);
  globalConfiguration() {}
  async configureServices() {
    setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware);
    this.Middleware.setErrorHandler({ enableExceptionFilters: true });
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}
@v5Controller("/new")
class NewController { @GET("/") list() { return { half: "v5" }; } }

(async () => {
  const app = createApp([createModule([NewController])]);
  const server = await serve(app, { port: 0, fallback: await new App().getRequestListener() });
  const ask = (path) => new Promise((resolve) => {
    let text = "";
    const request = get({ port: server.address().port, path, agent: false }, (res) => {
      res.on("data", (piece) => (text += piece));
      res.on("end", () => done("complete"));
      res.on("error", () => done("cut off"));
      const timer = setTimeout(() => done("left open"), 10000); // One of them, within the 60 s of runApplication().
      function done(end) { clearTimeout(timer); resolve({ end, status: res.statusCode, text }); request.destroy(); }
    });
  });
  const results = {};
  for (const path of ["/old/half", "/old/role", "/old/users/%zz", "/old/undefined", "/new"])
    results[path] = await ask(path);
  fs.writeFileSync("results.json", JSON.stringify(results));
  process.exit(0);
})();`;
    const run = runApplication({
      files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      installed: ["@expressots/core", "@expressots/micro", "class-validator", "class-transformer"],
      env: { NO_COLOR: "1", NODE_ENV: "production" },
    });
    if (!run.results) throw new Error(run.stdout + run.stderr);
    const complete = (status: number) => expect.objectContaining({ end: "complete", status });
    expect(run.results).toEqual({
      "/old/half": { end: "cut off", status: 200, text: "half" },
      "/old/role": complete(401),
      "/old/users/%zz": complete(400),
      "/old/undefined": complete(500),
      "/new": complete(200),
    });
    expect(JSON.stringify(run.results)).not.toContain(ROLE);
    expect(run.stdout + run.stderr).toContain(ROLE);
  }, 90_000);
});
