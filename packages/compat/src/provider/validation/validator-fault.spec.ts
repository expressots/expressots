// What a client is told when a validator throws: the application's own
// message outside production, in production only one meant for the client,
// and never one of the engine's, which quote the input.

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

  it("keeps the message of an Error outside production", () => {
    expect(validatorFault(new Error("The list is closed")).message).toBe(
      "The list is closed",
    );
    expect(logged).not.toHaveBeenCalled();
  });

  describe("in production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it.each([
      ["a plain Error", {}],
      ["an Error with a code", { code: "ECONNREFUSED" }],
      ["an Error with a code and a status", { code: "23505", status: 409 }],
    ])("withholds the message of %s, and logs the error", (_name, members) => {
      const error = Object.assign(
        new Error("connect ECONNREFUSED 10.0.0.7"),
        members,
      );
      expect(validatorFault(error).message).toBe(
        "Validation failed unexpectedly",
      );
      expect(logged).toHaveBeenCalledWith(
        "A validator threw an error",
        "validation",
        error,
      );
    });

    it.each([
      ["an AppError", new AppError("The list is closed", 409)],
      [
        "an error marked expose",
        Object.assign(new Error("The list is closed"), {
          status: 400,
          expose: true,
        }),
      ],
      [
        "an error marked expose that has a code",
        Object.assign(new Error("The list is closed"), {
          status: 400,
          expose: true,
          code: "LIST_CLOSED",
        }),
      ],
    ])("sends the message of %s", (_name, error) => {
      expect(validatorFault(error).message).toBe("The list is closed");
    });
  });
});
