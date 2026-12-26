// setErrorHandler({ problemJson: true }): what the built-in handler
// answers, and what it leaves exactly as it was without the option.

import "reflect-metadata";
import type { NextFunction, Request, Response } from "express";
import { Container } from "../di/inversify";
import { AppError } from "../error/app-error";
import { ExceptionFilterRegistry } from "../error/exception-filter-registry";
import { ExceptionHandlerMiddleware } from "../error/exception-handler-middleware";
import { Logger } from "../provider/logger/logger.provider";
import { Middleware } from "./middleware-service";

type ErrorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => unknown;

interface Answer {
  status?: number;
  type?: string;
  body?: Record<string, unknown>;
  next: Array<unknown>;
}

/** Run an error through the handler and collect what it answered. */
async function answer(
  handler: ErrorHandler,
  error: unknown,
  url = "/users/42",
): Promise<Answer> {
  const result: Answer = { next: [] };
  const req = { method: "GET", originalUrl: url, url, path: url.split("?")[0] };
  const res = {
    req,
    headersSent: false,
    status(code: number) {
      result.status = code;
      return res;
    },
    type(value: string) {
      result.type = value;
      return res;
    },
    get: () => result.type,
    json(body: Record<string, unknown>) {
      result.body = body;
      // As Express does: a JSON body with no type set is application/json.
      result.type ??= "application/json";
      res.headersSent = true;
      return res;
    },
  };
  await handler(
    error,
    req as unknown as Request,
    res as unknown as Response,
    (passed?: unknown) => result.next.push(passed),
  );
  return result;
}

function handlerFor(options: Parameters<Middleware["setErrorHandler"]>[0]): {
  middleware: Middleware;
  handler: ErrorHandler;
} {
  const middleware = new Middleware();
  middleware.setErrorHandler(options);
  return {
    middleware,
    handler: middleware.getErrorHandler() as unknown as ErrorHandler,
  };
}

const TYPES = "https://doc.expresso-ts.com/docs/errors/";
const environment = process.env.NODE_ENV;
let logged: jest.SpyInstance;

beforeEach(() => {
  logged = jest
    .spyOn(Logger.prototype, "error")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  process.env.NODE_ENV = environment;
  jest.restoreAllMocks();
});

describe("without the option", () => {
  it("answers as before 4.4: { code, error } as application/json", async () => {
    const { handler, middleware } = handlerFor({});

    expect(
      await answer(handler, new AppError("User 42 not found", 404)),
    ).toEqual({
      status: 404,
      type: "application/json",
      body: { code: 404, error: "User 42 not found" },
      next: [],
    });
    expect(await answer(handler, new Error("secret"))).toEqual({
      status: 500,
      type: "application/json",
      body: { code: 500, error: "An unexpected error occurred." },
      next: [],
    });
    expect(middleware.isProblemJsonEnabled()).toBe(false);
  });

  it("logs what it answers with a 5xx, whatever status the error has", async () => {
    const { handler } = handlerFor({});
    const upstream = Object.assign(new Error("secret"), { status: 404 });

    expect((await answer(handler, upstream, "/orders?page=2")).status).toBe(
      500,
    );
    await answer(handler, new AppError("Closed", 503));
    await answer(handler, new AppError("User 42 not found", 404));

    expect(logged.mock.calls).toEqual([
      ["Unhandled error in GET /orders", "error-handler", upstream],
      [
        "Unhandled error in GET /users/42",
        "error-handler",
        expect.objectContaining({ message: "Closed" }),
      ],
    ]);
  });
});

describe("with problemJson", () => {
  it("answers an AppError with a problem document that keeps code and error", async () => {
    const { handler, middleware } = handlerFor({ problemJson: true });

    expect(
      await answer(handler, new AppError("User 42 not found", 404)),
    ).toEqual({
      status: 404,
      type: "application/problem+json",
      body: {
        type: `${TYPES}not-found`,
        title: "Not Found",
        status: 404,
        detail: "User 42 not found",
        instance: "/users/42",
        code: 404,
        error: "User 42 not found",
      },
      next: [],
    });
    expect(middleware.isProblemJsonEnabled()).toBe(true);
  });

  it("leaves the query string out of instance", async () => {
    const { handler } = handlerFor({ problemJson: true });

    const { body } = await answer(
      handler,
      new AppError("no", 403),
      "/reset?token=s3cret",
    );

    expect(body?.instance).toBe("/reset");
    expect(JSON.stringify(body)).not.toContain("s3cret");
  });

  it("says what an unexpected error was outside production", async () => {
    process.env.NODE_ENV = "development";
    const { handler } = handlerFor({ problemJson: true });

    const { status, body } = await answer(
      handler,
      new TypeError("x is undefined"),
    );

    expect(status).toBe(500);
    expect(body).toEqual({
      type: `${TYPES}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "x is undefined",
      instance: "/users/42",
      errorCode: "EXP2002",
      code: 500,
      error: "An unexpected error occurred.",
    });
  });

  it("says nothing about an unexpected error in production", async () => {
    process.env.NODE_ENV = "production";
    const { handler } = handlerFor({ problemJson: true });

    const { body } = await answer(handler, new Error("password is hunter2"));

    expect(body?.detail).toBe("An unexpected error occurred.");
    expect(JSON.stringify(body)).not.toContain("hunter2");
    expect(body).not.toHaveProperty("stack");
  });

  it("answers a client error from middleware with its own status", async () => {
    const { handler } = handlerFor({ problemJson: true });
    const malformed = Object.assign(
      new SyntaxError("Unexpected token } in JSON"),
      {
        status: 400,
        expose: true,
      },
    );

    const { status, body } = await answer(handler, malformed);

    expect(status).toBe(400);
    expect(body).toMatchObject({
      type: `${TYPES}bad-request`,
      title: "Bad Request",
      detail: "Unexpected token } in JSON",
      code: 400,
    });
  });

  it("logs an error it answered with a 5xx, and not one it answered with a 4xx", async () => {
    const { handler } = handlerFor({ problemJson: true });
    const failure = new Error("boom");

    await answer(handler, new AppError("User 42 not found", 404));
    expect(logged).not.toHaveBeenCalled();

    await answer(handler, failure, "/orders?page=2");
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "Unhandled error in GET /orders",
      "error-handler",
      failure,
    );
  });

  it("in production keeps a 4xx status, withholds the text and logs it", async () => {
    process.env.NODE_ENV = "production";
    const { handler } = handlerFor({ problemJson: true });
    const upstream = Object.assign(new Error("billing.internal said no"), {
      status: 404,
    });

    const { status, body } = await answer(handler, upstream, "/orders?page=2");

    expect(status).toBe(404);
    expect(body).toMatchObject({
      detail: "An unexpected error occurred.",
      error: "An unexpected error occurred.",
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "Unhandled error in GET /orders",
      "error-handler",
      upstream,
    );
  });

  it("puts the stack trace in the document only with showStackTrace", async () => {
    const stdout = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
    const plain = await answer(
      handlerFor({ problemJson: true }).handler,
      new Error("x"),
    );
    const withStack = await answer(
      handlerFor({ problemJson: true, showStackTrace: true }).handler,
      new Error("x"),
    );
    stdout.mockRestore();

    expect(plain.body).not.toHaveProperty("stack");
    expect((withStack.body?.stack as Array<string>)[0]).toBe("Error: x");
  });

  it("passes the error on when the response has already started", async () => {
    const { handler } = handlerFor({ problemJson: true });
    const result: Array<unknown> = [];
    const failure = new Error("late");

    await handler(
      failure,
      { method: "GET", originalUrl: "/stream" } as unknown as Request,
      { headersSent: true } as unknown as Response,
      (passed?: unknown) => result.push(passed),
    );

    expect(result).toEqual([failure]);
  });

  it("has no effect on a custom handler, which writes its own response", async () => {
    const custom = jest.fn();
    const { handler, middleware } = handlerFor({
      problemJson: true,
      errorHandler: custom,
    });

    expect(handler).toBe(custom);
    expect(middleware.isProblemJsonEnabled()).toBe(false);
  });

  it("leaves an error that an exception filter answers to the filter", async () => {
    const container = new Container();
    container.bind(Logger).toConstantValue(new Logger());
    const withOption = handlerFor({
      problemJson: true,
      enableExceptionFilters: true,
      container,
    });
    const without = handlerFor({ enableExceptionFilters: true, container });
    const error = new AppError("User 42 not found", 404);

    const first = await answer(withOption.handler, error);
    const second = await answer(without.handler, error);

    // Timestamps aside, the filter's answer is the same either way.
    expect({ ...first.body, timestamp: undefined }).toEqual({
      ...second.body,
      timestamp: undefined,
    });
    expect(first.status).toBe(second.status);
  });
});

describe("an error no exception filter handles", () => {
  const noFilters = {
    getFilters: () => [],
  } as unknown as ExceptionFilterRegistry;

  it("is answered with { code, error } when no fallback is given", async () => {
    const middleware = new ExceptionHandlerMiddleware(
      undefined,
      noFilters,
      false,
    );

    const result = await answer(
      middleware.handle as ErrorHandler,
      new AppError("User 42 not found", 404),
    );

    expect(result.type).toBe("application/json");
    expect(result.body).toEqual({ code: 404, error: "User 42 not found" });
  });

  it("shows its message in the stack trace outside production only", async () => {
    const middleware = new ExceptionHandlerMiddleware(
      undefined,
      noFilters,
      true,
    );
    const stackOf = async (error: Error): Promise<unknown> =>
      (await answer(middleware.handle as ErrorHandler, error)).body?.stack;
    const error = new Error("password hunter2 rejected");

    expect(await stackOf(error)).toBe(error.stack);
    process.env.NODE_ENV = "production";
    expect(await stackOf(error)).toMatch(
      /^An unexpected error occurred\.\n\s+at /,
    );
    expect(await stackOf(error)).not.toContain("hunter2");
    expect(await stackOf(new AppError("No user", 404))).toContain("No user");
  });

  it("is handed to the fallback when there is one", async () => {
    const fallback = jest.fn();
    const middleware = new ExceptionHandlerMiddleware(
      undefined,
      noFilters,
      false,
      fallback,
    );
    const error = new AppError("User 42 not found", 404);

    const result = await answer(middleware.handle as ErrorHandler, error);

    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback.mock.calls[0][0]).toBe(error);
    expect(result.body).toBeUndefined();
  });
});
