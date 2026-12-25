// What a client is told when a validator throws: the application's own
// message, and never one of the engine's, which quote the input.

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

  it("keeps the message of an Error the application throws", () => {
    expect(validatorFault(new Error("The list is closed")).message).toBe(
      "The list is closed",
    );
  });
});
