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
  errorTypeUriForStatus,
  problemFromError,
  statusTitle,
} from "../../../micro/src/problem";

// @expressots/micro cannot import core, so it carries its own copy of the
// problem document rules. These tests keep that copy equal to core's. They
// live here, not in micro, so micro does not depend on core: core depends
// on micro.
describe("problem documents, compared with @expressots/core", () => {
  it("uses the same media type and type URIs", () => {
    expect(PROBLEM_JSON).toBe(CORE_PROBLEM_JSON);
    expect(ERROR_TYPE_BASE_URI).toBe(CORE_BASE_URI);
    for (let status = 400; status <= 599; status++) {
      expect([status, errorTypeUriForStatus(status)]).toEqual([
        status,
        coreTypeUriForStatus(status),
      ]);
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
      "a withheld 400",
      Object.assign(new Error("secret"), { status: 400, expose: false }),
    ],
    [
      "a framework code",
      Object.assign(new Error("No route"), {
        code: "EXP2003",
        status: 404,
        expose: true,
      }),
    ],
  ])("builds the same document as core for %s", (_, error) => {
    for (const exposeUnexpected of [false, true]) {
      const options = { instance: "/users/42", exposeUnexpected };
      expect(problemFromError(error, options)).toEqual(
        coreProblemFromError(error, options),
      );
    }
  });

  // They differ here on purpose. For core a 4xx status is enough to send an
  // error's text. micro asks for `HttpError`, `AppError` or `expose: true`:
  // the error of an HTTP client has a 4xx status too, and its text is not
  // for the caller.
  it("keeps the text of another error with a 4xx status, where core sends it", () => {
    const error = Object.assign(new Error("Unexpected token"), { status: 400 });
    expect(problemFromError(error)).toEqual({
      type: "https://doc.expresso-ts.com/docs/errors/internal-server-error",
      title: "Bad Request",
      status: 400,
      detail: "An unexpected error occurred.",
      errorCode: "EXP2002",
    });
    expect(coreProblemFromError(error).detail).toBe("Unexpected token");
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
