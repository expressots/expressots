import "reflect-metadata";
import {
  AppError,
  ERROR_TYPE_BASE_URI as CORE_BASE_URI,
  PROBLEM_JSON as CORE_PROBLEM_JSON,
  errorTypeUriForStatus as coreTypeUriForStatus,
  problemFromError as coreProblemFromError,
  statusTitle as coreStatusTitle,
} from "../index";
// micro's own copy, from its source: the package exports none of these.
import {
  ERROR_TYPE_BASE_URI,
  HttpError,
  PROBLEM_JSON,
  problemFromError,
  statusTitle,
} from "../../../micro/src/problem";

/** An error class of the application, with the name of another one. */
const named = (name: string): new (message: string) => Error =>
  ({
    [name]: class extends Error {
      public readonly details = { host: "secret" };
    },
  })[name];

// @expressots/micro cannot import core, so it carries its own copy of the
// problem document rules. These tests keep that copy equal to core's. They
// live here, not in micro, so micro does not depend on core: core depends
// on micro.
describe("problem documents, compared with @expressots/core", () => {
  it("uses the same media type and type URIs", () => {
    expect(PROBLEM_JSON).toBe(CORE_PROBLEM_JSON);
    expect(ERROR_TYPE_BASE_URI).toBe(CORE_BASE_URI);
    for (let status = 400; status <= 599; status++) {
      expect([
        status,
        problemFromError(new HttpError(status, "x")).type,
      ]).toEqual([status, coreTypeUriForStatus(status)]);
      expect([status, statusTitle(status)]).toEqual([
        status,
        coreStatusTitle(status),
      ]);
    }
  });

  it.each([
    ["an AppError", new AppError("User 42 not found", 404)],
    [
      "an AppError with a code",
      new AppError("Taken", 409, undefined, { errorCode: "TAKEN" }),
    ],
    ["a 500 AppError", new AppError("Payment provider is down", 500)],
    ["a plain error", new Error("database password rejected")],
    [
      "an http-errors 400",
      Object.assign(new Error("Unexpected token"), {
        status: 400,
        expose: true,
      }),
    ],
    [
      "an exposed error with its members",
      Object.assign(new Error("Taken"), {
        status: 409,
        expose: true,
        errorCode: "TAKEN",
        details: { field: "email" },
      }),
    ],
    [
      "an exposed 503",
      Object.assign(new Error("Closed"), { status: 503, expose: true }),
    ],
    [
      "a framework code",
      Object.assign(new Error("No route"), {
        code: "EXP2003",
        status: 404,
        expose: true,
      }),
    ],
    [
      "a class that is only named AppError, without a status",
      new (named("AppError"))("secret"),
    ],
    [
      "a class that is only named AppError, with a status",
      Object.assign(new (named("AppError"))("Taken"), { statusCode: 409 }),
    ],
    ["an AppError with a status that is no error", new AppError("secret", 200)],
  ])("builds the same document as core for %s", (_, error) => {
    for (const exposeUnexpected of [false, true]) {
      const options = { instance: "/users/42", exposeUnexpected };
      expect(problemFromError(error, options)).toEqual(
        coreProblemFromError(error, options),
      );
    }
  });

  // A difference from core: here micro still gives the type of a 500. Core's
  // type is the one of the status that is sent.
  it.each([
    [
      "another error with a 4xx status",
      Object.assign(new Error("secret"), {
        status: 404,
        details: { host: "secret" },
      }),
    ],
    [
      "a withheld 400",
      Object.assign(new Error("secret"), { status: 400, expose: false }),
    ],
  ])("differs from core only in the type for %s", (_, error) => {
    const options = { instance: "/users/42" };
    const core = coreProblemFromError(error, options);
    expect(core.type).toBe(coreTypeUriForStatus(core.status));
    expect(problemFromError(error, options)).toEqual({
      ...core,
      type: coreTypeUriForStatus(500),
    });
  });

  // Another difference from core: core sends a thrown string as `detail`
  // outside production. Here only an error's message is ever sent.
  it("never sends back a thrown value that is not an error", () => {
    for (const exposeUnexpected of [false, true]) {
      expect(problemFromError("token=abc123", { exposeUnexpected })).toEqual({
        type: "https://doc.expresso-ts.com/docs/errors/internal-server-error",
        title: "Internal Server Error",
        status: 500,
        detail: "An unexpected error occurred.",
        errorCode: "EXP2002",
      });
    }
  });

  it("answers an HttpError as core answers the same AppError", () => {
    const ours = problemFromError(
      new HttpError(422, "Too short", { errorCode: "SHORT" }),
    );
    const core = coreProblemFromError(
      new AppError("Too short", 422, undefined, { errorCode: "SHORT" }),
    );
    expect(ours).toEqual(core);
  });
});
