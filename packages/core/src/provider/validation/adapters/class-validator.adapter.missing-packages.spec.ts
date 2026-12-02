// What the class-validator adapter does when its packages cannot be
// loaded: it lets the value through, as it always has, and now says so.

import { resetDevWarnings } from "../../../diagnostics/dev-warning";
import { packageResolver } from "../../dto-validator/package-resolver";
import { Logger } from "../../logger/logger.provider";
import { ClassValidatorAdapter } from "./class-validator.adapter";

jest.mock("../../dto-validator/package-resolver", () => ({
  packageResolver: jest.fn(),
}));

const resolverMock = packageResolver as jest.MockedFunction<
  typeof packageResolver
>;

class CreateUserDto {
  nickname!: string;
}

describe("ClassValidatorAdapter without its packages", () => {
  const environment = { ...process.env };
  let warnings: Array<string>;

  /** Make only the named packages loadable. */
  function installed(...names: Array<string>): void {
    resolverMock.mockImplementation(async (name: string) =>
      names.includes(name) ? { validate: async () => [] } : undefined,
    );
  }

  beforeEach(() => {
    resetDevWarnings();
    warnings = [];
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((message: string) => {
        warnings.push(message);
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resolverMock.mockReset();
    process.env = { ...environment };
  });

  it("accepts the value and names the one package that is missing", async () => {
    installed("class-validator");

    const result = await new ClassValidatorAdapter().validate(
      { nickname: "ab" },
      CreateUserDto,
    );

    expect(result).toEqual({ success: true, data: { nickname: "ab" } });
    expect(warnings).toEqual([
      [
        "Validation skipped: class-transformer could not be loaded, so a value typed with a class-validator class is accepted unchecked.",
        "  Fix: install class-validator and class-transformer in the application.",
        "  Code: EXP3002",
      ].join("\n"),
    ]);
  });

  it("names both packages when both are missing", async () => {
    installed();

    await new ClassValidatorAdapter().validate({}, CreateUserDto);

    expect(warnings[0]).toContain(
      "class-validator and class-transformer could not be loaded",
    );
  });

  it("says it once, not once per value", async () => {
    installed();
    const adapter = new ClassValidatorAdapter();

    await adapter.validate({}, CreateUserDto);
    await adapter.validate({}, CreateUserDto);
    await new ClassValidatorAdapter().validate({}, CreateUserDto);

    expect(warnings).toHaveLength(1);
  });

  it("is silent in production, where the value is still accepted", async () => {
    process.env.NODE_ENV = "production";
    installed();

    const result = await new ClassValidatorAdapter().validate(
      { nickname: "ab" },
      CreateUserDto,
    );

    expect(result.success).toBe(true);
    expect(warnings).toEqual([]);
  });
});
