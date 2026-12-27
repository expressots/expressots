// What the class-validator adapter does when its packages cannot be
// loaded. A class with no rules has nothing to apply, so its value passes
// and a development warning says the packages are missing. A class that
// declares rules is refused: nothing can apply them.

import * as nodeRequire from "../../../utils/node-require";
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

  describe("for a class that declares rules", () => {
    class RatedDto {
      stars!: number;
    }
    const global = globalThis as { classValidatorMetadataStorage?: unknown };
    let savedStorage: unknown;

    beforeEach(() => {
      // As class-validator leaves it after `@Min(1) stars` was applied:
      // one store on the global object, asked for a class's rules.
      savedStorage = global.classValidatorMetadataStorage;
      global.classValidatorMetadataStorage = {
        getTargetValidationMetadatas: (target: unknown) =>
          target === RatedDto ? [{ propertyName: "stars", name: "min" }] : [],
      };
    });

    afterEach(() => {
      global.classValidatorMetadataStorage = savedStorage;
    });

    it("refuses the value, with the code and the fix", async () => {
      installed("class-validator");

      const refused = new ClassValidatorAdapter().validate(
        { stars: 99 },
        RatedDto,
      );

      await expect(refused).rejects.toMatchObject({
        name: "FrameworkError",
        code: "EXP3002",
        message: [
          "RatedDto declares validation rules, but class-transformer could not be loaded, so the rules cannot be applied.",
          "  Why: accepting the value unchecked would let through what the rules forbid.",
          "  Fix: install class-validator and class-transformer in the application.",
          "  Code: EXP3002",
        ].join("\n"),
      });
    });

    it("refuses the class when its route is registered", () => {
      const isInstalled = jest
        .spyOn(nodeRequire, "isInstalled")
        .mockImplementation((name) => name === "class-validator");
      const adapter = new ClassValidatorAdapter();

      expect(() =>
        adapter.refuseUnappliedRules(RatedDto, "RatingController.create"),
      ).toThrow(
        expect.objectContaining({
          code: "EXP3002",
          details: expect.objectContaining({
            requestedBy: "RatingController.create",
          }),
        }),
      );
      // No rules, or both packages there: nothing to refuse.
      adapter.refuseUnappliedRules(CreateUserDto, "UserController.create");
      isInstalled.mockReturnValue(true);
      adapter.refuseUnappliedRules(RatedDto, "RatingController.create");
    });

    it("refuses it in production too", async () => {
      process.env.NODE_ENV = "production";
      installed();

      await expect(
        new ClassValidatorAdapter().validate({ stars: 99 }, RatedDto),
      ).rejects.toMatchObject({ code: "EXP3002" });
    });

    it("still accepts a class in the same application that declares none", async () => {
      installed("class-validator");

      const result = await new ClassValidatorAdapter().validate(
        { nickname: "ab" },
        CreateUserDto,
      );

      expect(result).toEqual({ success: true, data: { nickname: "ab" } });
    });
  });
});
