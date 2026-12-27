// What a client is told when a validator throws: the application's own
// message, never one of the engine's, which quote the input, and in production
// none of an error with a `code`, which a library wrote. Those are logged.

import { AppError } from "../../error/app-error";
import { Logger } from "../logger/logger.provider";
import { validatorFault } from "./validator-fault";

const thrownBy = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("nothing was thrown");
};

const withCode = (code: unknown): Error =>
  Object.assign(new Error("The list is closed"), { code });

describe("validatorFault()", () => {
  const environment = process.env.NODE_ENV;
  let logged: jest.SpyInstance;

  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation();
  });
  afterEach(() => {
    logged.mockRestore();
    process.env.NODE_ENV = environment;
  });

  it.each([
    ["JSON.parse", () => JSON.parse("s3cret")],
    ["BigInt", () => BigInt("s3cret")],
    ["in", () => "key" in ("s3cret" as unknown as object)],
  ])("does not pass on the engine's message: %s", (_name, run) => {
    const error = thrownBy(run);
    expect((error as Error).message).toMatch(/s3cr/);
    expect(validatorFault(error)).toEqual({
      path: "",
      message: "Validation failed unexpectedly",
      code: "validation_error",
    });
  });

  class ClosedError extends Error {}

  it.each<[string, string, Error]>([
    ["production", "an Error", new Error("The list is closed")],
    ["production", "an AppError", new AppError("The list is closed", 409)],
    [
      "production",
      "an AppError with a code",
      Object.assign(new AppError("The list is closed", 409), { code: "L1" }),
    ],
    ["production", "a class", new ClosedError("The list is closed")],
    ["production", "an empty code", withCode(undefined)],
    ["development", "an error with a code", withCode("L1")],
  ])("keeps in %s the message of %s", (env, _name, error) => {
    process.env.NODE_ENV = env;
    expect(validatorFault(error).message).toBe("The list is closed");
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ["an error with a code", withCode("L1")],
    ["an error with a number as its code", withCode(0)],
    ["a value that is no Error", "The list is closed"],
  ])("logs in production %s, and does not send its text", (_name, error) => {
    process.env.NODE_ENV = "production";
    expect(validatorFault(error).message).toBe(
      "Validation failed unexpectedly",
    );
    expect(logged.mock.calls).toEqual([
      ["A validator threw an error", "validation", error],
    ]);
  });
});
