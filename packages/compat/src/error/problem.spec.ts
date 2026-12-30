import type { Response } from "express";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { AppError } from "./app-error";
import {
  PROBLEM_JSON,
  isWithheld,
  problemFromError,
  problemInstance,
  sendProblem,
  statusOfError,
  statusTitle,
} from "./problem";

const TYPES = "https://doc.expresso-ts.com/docs/errors/";

/** An error as a body parser raises it: a status and a message to show. */
function httpError(status: number, message: string, expose = true): Error {
  return Object.assign(new Error(message), {
    status,
    statusCode: status,
    expose,
  });
}

describe("statusOfError", () => {
  it("is an AppError's own status", () => {
    expect(statusOfError(new AppError("gone", 410))).toBe(410);
  });

  it("is the status an error from middleware carries", () => {
    expect(statusOfError(httpError(413, "request entity too large"))).toBe(413);
    expect(
      statusOfError(Object.assign(new Error("x"), { statusCode: 400 })),
    ).toBe(400);
  });

  it("is 500 for an error that carries none, or one that is not an error status", () => {
    expect(statusOfError(new TypeError("x is undefined"))).toBe(500);
    expect(statusOfError(Object.assign(new Error("x"), { status: 200 }))).toBe(
      500,
    );
    expect(
      statusOfError(Object.assign(new Error("x"), { status: "404" })),
    ).toBe(500);
    expect(statusOfError("a string was thrown")).toBe(500);
    expect(statusOfError(undefined)).toBe(500);
    expect(statusOfError(null)).toBe(500);
  });
});

describe("statusTitle", () => {
  it("is the status's reason phrase", () => {
    expect(statusTitle(404)).toBe("Not Found");
    expect(statusTitle(422)).toBe("Unprocessable Content");
    expect(statusTitle(500)).toBe("Internal Server Error");
  });

  it("falls back to the class of a status it has no phrase for", () => {
    expect(statusTitle(499)).toBe("Client Error");
    expect(statusTitle(599)).toBe("Server Error");
  });
});

describe("problemFromError", () => {
  describe("for an AppError", () => {
    it("uses its status, type and message", () => {
      expect(
        problemFromError(new AppError("User 42 not found", 404), {
          instance: "/users/42",
        }),
      ).toEqual({
        type: `${TYPES}not-found`,
        title: "Not Found",
        status: 404,
        detail: "User 42 not found",
        instance: "/users/42",
      });
    });

    it("sends its message whatever the status: it was written for the client", () => {
      const problem = problemFromError(
        new AppError("Payment provider is down", 503),
      );

      expect(problem).toEqual({
        type: "about:blank",
        title: "Service Unavailable",
        status: 503,
        detail: "Payment provider is down",
      });
    });

    it("carries its code, details, validation errors, type and instance", () => {
      const error = new AppError("Email is taken", 409, "users", {
        errorCode: "USER_EMAIL_TAKEN",
        details: { field: "email" },
        instance: "/users",
        type: "https://example.com/problems/email-taken",
        validationErrors: [{ property: "email", messages: ["already used"] }],
      });

      expect(problemFromError(error, { instance: "/ignored" })).toEqual({
        type: "https://example.com/problems/email-taken",
        title: "Conflict",
        status: 409,
        detail: "Email is taken",
        instance: "/users",
        errorCode: "USER_EMAIL_TAKEN",
        details: { field: "email" },
        validationErrors: [{ property: "email", messages: ["already used"] }],
      });
    });
  });

  describe("for a client error from middleware", () => {
    it("uses the status and the message the middleware exposes", () => {
      expect(
        problemFromError(
          httpError(400, "Unexpected token } in JSON at position 12"),
        ),
      ).toEqual({
        type: `${TYPES}bad-request`,
        title: "Bad Request",
        status: 400,
        detail: "Unexpected token } in JSON at position 12",
      });
    });

    it("sends the members of an error marked expose", () => {
      const error = Object.assign(httpError(409, "Taken"), {
        errorCode: "TAKEN",
        details: { field: "email" },
        validationErrors: [{ property: "email", messages: ["already used"] }],
      });
      expect(problemFromError(error)).toMatchObject({
        detail: "Taken",
        errorCode: "TAKEN",
        details: { field: "email" },
        validationErrors: [{ property: "email", messages: ["already used"] }],
      });
    });

    it("has the type of its status when an unexpected error carries one", () => {
      const typeOf = (status: number) =>
        problemFromError(Object.assign(new Error("own"), { status })).type;
      expect(typeOf(409)).toBe(`${TYPES}conflict`);
      expect(typeOf(500)).toBe(`${TYPES}internal-server-error`);
      expect(typeOf(418)).toBe("about:blank");
    });

    it("keeps the status of an error that carries only a status, and withholds the rest", () => {
      const error = Object.assign(new Error("GET http://billing.internal"), {
        status: 404,
        errorCode: "BILLING",
        details: { host: "billing.internal" },
        validationErrors: [{ property: "id", messages: ["billing"] }],
      });
      expect(problemFromError(error)).toEqual({
        type: `${TYPES}not-found`,
        title: "Not Found",
        status: 404,
        detail: "An unexpected error occurred.",
        errorCode: "EXP2002",
      });
      expect(problemFromError(error, { exposeUnexpected: true }).detail).toBe(
        "GET http://billing.internal",
      );
    });

    it("withholds a message the middleware does not expose", () => {
      const problem = problemFromError(
        httpError(401, "token signature mismatch", false),
      );

      expect(problem.status).toBe(401);
      expect(problem.detail).toBe("An unexpected error occurred.");
      expect(JSON.stringify(problem)).not.toContain("signature");
    });
  });

  describe("for a request the body parser refused", () => {
    const refusal = (members: object, message = "s3cret", status = 400) =>
      Object.assign(httpError(status, message), members);

    it.each([
      ["entity.parse.failed", 400, /could not be parsed/],
      ["entity.verify.failed", 403, /did not pass the application's check/],
      ["entity.too.large", 413, /too large/],
      ["parameters.too.many", 413, /too many parameters/],
      ["querystring.parse.rangeError", 400, /nested too deeply/],
      ["charset.unsupported", 415, /charset/],
      ["encoding.unsupported", 415, /Content-Encoding is not supported/],
      ["request.size.invalid", 400, /Content-Length/],
      ["request.aborted", 400, /ended before/],
    ])("has a fixed text for %s", (type, status, text) => {
      const problem = problemFromError(refusal({ type }, "s3cret", status), {
        includeStack: true,
        exposeUnexpected: true,
        legacyMembers: true,
      });
      expect(problem.status).toBe(status);
      expect(problem.detail).toMatch(text);
      expect(JSON.stringify(problem)).not.toContain("s3cret");
    });

    it.each([
      "Z_DATA_ERROR",
      "Z_BUF_ERROR",
      "ERR__ERROR_FORMAT_PADDING_1",
      "ZSTD_error_prefix_unknown",
    ])("has a fixed text for a body that fails with %s", (code) => {
      const problem = problemFromError(refusal({ code, errno: -3 }));
      expect(problem.detail).toMatch(/could not be decompressed/);
    });

    it("has a fixed text for an error of verify or the parsing that has a type of its own", () => {
      const of = (body: unknown) =>
        problemFromError(refusal({ type: "SignatureError", body })).detail;
      expect(of(Buffer.from("{}"))).toMatch(/did not pass/);
      expect(of("{}")).toMatch(/could not be parsed/);
    });

    const members = {
      details: { key: "s3cret" },
      errorCode: "S3CRET",
      validationErrors: [{ property: "s3cret", constraints: {} }],
    };

    it.each<[string, object]>([
      ["verify", { type: "entity.verify.failed", body: Buffer.from("{}") }],
      ["the parsing", { type: "entity.parse.failed", body: "{}" }],
      ["the decompression", { code: "Z_DATA_ERROR", errno: -3 }],
      ["a limit", { type: "entity.too.large" }],
    ])("has no other member of an error of %s", (_name, marks) => {
      const problem = problemFromError(
        refusal({ ...marks, ...members, code: "EXP9999", ...marks }),
        { includeStack: true, exposeUnexpected: true },
      );
      expect(Object.keys(problem)).toEqual([
        "type",
        "title",
        "status",
        "detail",
      ]);
      expect(JSON.stringify(problem)).not.toMatch(/s3cret|EXP9999/i);
    });

    it("has a fixed text for a class named HttpError, also with a 5xx", () => {
      class HttpError extends Error {}
      const made = (status: number) =>
        problemFromError(
          Object.assign(new HttpError("s3cret"), members, {
            status,
            expose: true,
            type: "entity.verify.failed",
            body: Buffer.from("{}"),
          }),
        );
      expect(made(401).detail).toMatch(/did not pass/);
      expect(made(503).detail).toBe("An unexpected error occurred.");
      expect(JSON.stringify([made(401), made(503)])).not.toMatch(/s3cret/i);
    });

    it("keeps what an AppError says to the client", () => {
      const app = Object.assign(
        new AppError("Sign the body", 401, "webhooks", {
          errorCode: "UNSIGNED",
        }),
        { expose: true, body: Buffer.from("{}") },
      );
      expect(problemFromError(app)).toMatchObject({
        detail: "Sign the body",
        errorCode: "UNSIGNED",
      });
      // An error of a handler has no body from the parser.
      expect(problemFromError(refusal({ type: "taken" }, "Taken")).detail).toBe(
        "Taken",
      );
    });
  });

  describe("for an unexpected error", () => {
    const error = new TypeError(
      "Cannot read properties of undefined (reading 'email')",
    );

    it("says nothing about it by default", () => {
      const problem = problemFromError(error, { instance: "/api/users" });

      expect(problem).toEqual({
        type: `${TYPES}internal-server-error`,
        title: "Internal Server Error",
        status: 500,
        detail: "An unexpected error occurred.",
        instance: "/api/users",
        errorCode: "EXP2002",
      });
    });

    it("gives its message when asked to, for development", () => {
      const problem = problemFromError(error, { exposeUnexpected: true });

      expect(problem.detail).toBe(
        "Cannot read properties of undefined (reading 'email')",
      );
      expect(problem.errorCode).toBe("EXP2002");
    });

    it("treats a 5xx from middleware as unexpected", () => {
      const problem = problemFromError(
        httpError(502, "upstream at 10.0.0.7 refused", false),
      );

      expect(problem.status).toBe(502);
      expect(problem.title).toBe("Bad Gateway");
      expect(problem.detail).toBe("An unexpected error occurred.");
      expect(problem.errorCode).toBe("EXP2002");
    });

    it("keeps the framework's own code when the error has one", () => {
      const problem = problemFromError(
        new FrameworkError("Mailer is not bound.", "EXP1001"),
      );

      expect(problem.status).toBe(500);
      expect(problem.errorCode).toBe("EXP1001");
    });

    it("builds a document from a value that is not an Error", () => {
      expect(problemFromError("boom", { exposeUnexpected: true })).toEqual({
        type: `${TYPES}internal-server-error`,
        title: "Internal Server Error",
        status: 500,
        detail: "boom",
        errorCode: "EXP2002",
      });
      expect(problemFromError(undefined).status).toBe(500);
      expect(problemFromError(null).status).toBe(500);
    });
  });

  it("asks a class that is only named AppError for a status too", () => {
    const Own = { AppError: class extends Error {} }.AppError;
    const error = Object.assign(new Own("password rejected"), {
      type: "urn:secret",
      details: { host: "db.internal" },
      errorCode: "DB",
    });

    expect(isWithheld(error, true)).toBe(true);
    expect(problemFromError(error)).toEqual({
      type: `${TYPES}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "An unexpected error occurred.",
      errorCode: "EXP2002",
    });
    expect(isWithheld(Object.assign(error, { status: 409 }), true)).toBe(false);
  });

  describe("the stack trace", () => {
    it("is left out unless asked for", () => {
      expect(problemFromError(new Error("x"))).not.toHaveProperty("stack");
    });

    it("is an array of lines, the message first", () => {
      const problem = problemFromError(new Error("x"), {
        includeStack: true,
        exposeUnexpected: true,
      });
      const stack = problem.stack as Array<string>;

      expect(Array.isArray(stack)).toBe(true);
      expect(stack[0]).toBe("Error: x");
      expect(stack[1]).toMatch(/^\s+at /);
    });

    it.each([
      ["one line", "password hunter2 rejected"],
      ["several lines", "rejected:\n    at hunter2\nhunter2"],
      ["no text", ""],
    ])("has no message of %s that is withheld", (_, message) => {
      const error = new TypeError(message);
      error.stack += "\nCaused by: Error: hunter2\n    at f (/hunter2.ts:1:1)";

      const { stack } = problemFromError(error, { includeStack: true });

      expect(stack).not.toEqual([]);
      expect(JSON.stringify(stack)).not.toContain("hunter2");
      const [first, second] = stack as Array<string>;
      expect(first).toBe("An unexpected error occurred.");
      expect(second).toMatch(/^\s+at .*problem\.spec\.ts/);
    });

    it("keeps the message of an error meant for the client", () => {
      const error = new AppError("User 42 not found", 404);
      const { stack } = problemFromError(error, { includeStack: true });

      expect((stack as Array<string>)[0]).toContain("User 42 not found");
    });

    it("is cut to twenty lines", () => {
      const error = new Error("deep");
      error.stack = [
        "Error: deep",
        ...Array.from({ length: 60 }, (_, i) => `    at f${i}`),
      ].join("\n");

      expect(
        problemFromError(error, { includeStack: true }).stack,
      ).toHaveLength(20);
    });
  });

  describe("the members of the response before 4.4", () => {
    it("are added on request, with the values that response had", () => {
      expect(
        problemFromError(new AppError("User 42 not found", 404), {
          legacyMembers: true,
        }),
      ).toMatchObject({ code: 404, error: "User 42 not found" });

      expect(
        problemFromError(new Error("secret"), {
          legacyMembers: true,
          exposeUnexpected: true,
        }),
      ).toMatchObject({
        code: 500,
        error: "An unexpected error occurred.",
        detail: "secret",
      });
    });

    it("are left out otherwise", () => {
      const problem = problemFromError(new AppError("nope", 403));

      expect(problem).not.toHaveProperty("code");
      expect(problem).not.toHaveProperty("error");
    });
  });
});

describe("sendProblem", () => {
  it("sends the document with its status and the problem media type", () => {
    const calls: Array<[string, unknown]> = [];
    const res = {
      status: (code: number) => (calls.push(["status", code]), res),
      type: (value: string) => (calls.push(["type", value]), res),
      json: (body: unknown) => (calls.push(["json", body]), res),
    } as unknown as Response;
    const problem = problemFromError(new AppError("nope", 403));

    sendProblem(res, problem);

    expect(calls).toEqual([
      ["status", 403],
      ["type", "application/problem+json"],
      ["json", problem],
    ]);
    expect(PROBLEM_JSON).toBe("application/problem+json");
  });
});

describe("problemInstance", () => {
  it("is the path without the query string or fragment", () => {
    expect(problemInstance("/users/42")).toBe("/users/42");
    expect(problemInstance("/reset?token=s3cret")).toBe("/reset");
    expect(problemInstance("/docs#section")).toBe("/docs");
  });

  it("is undefined when there is no URL", () => {
    expect(problemInstance(undefined)).toBeUndefined();
    expect(problemInstance("")).toBeUndefined();
  });
});
