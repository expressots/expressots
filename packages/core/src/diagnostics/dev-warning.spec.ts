// Development warnings: printed once, with a code and a fix, and never in
// production.

import { Logger } from "../provider/logger/logger.provider";
import {
  devWarning,
  devWarningsEnabled,
  resetDevWarnings,
} from "./dev-warning";

describe("devWarning", () => {
  const environment = { ...process.env };
  let printed: Array<{ message: string; module?: string }>;

  beforeEach(() => {
    resetDevWarnings();
    printed = [];
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((message: string, module?: unknown) => {
        printed.push({ message, module: module as string | undefined });
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  const text = () => ({
    summary: "@body() is undefined in UserController.create.",
    details: {
      why: "no body parser handled it.",
      fix: "call this.Middleware.parse().",
    },
  });

  it("prints the summary, the details and the code", () => {
    expect(devWarning("EXP2001", text)).toBe(true);

    expect(printed).toEqual([
      {
        message: [
          "@body() is undefined in UserController.create.",
          "  Why: no body parser handled it.",
          "  Fix: call this.Middleware.parse().",
          "  Code: EXP2001",
        ].join("\n"),
        module: "dev-warning",
      },
    ]);
  });

  it("prints a warning once", () => {
    devWarning("EXP2001", text);

    expect(devWarning("EXP2001", text)).toBe(false);
    expect(printed).toHaveLength(1);
  });

  it("prints once per key when a key is given", () => {
    devWarning("EXP2001", text, "UserController.create");
    devWarning("EXP2001", text, "UserController.create");
    devWarning("EXP2001", text, "OrderController.create");

    expect(printed).toHaveLength(2);
  });

  it("keeps different codes apart", () => {
    devWarning("EXP2001", text);
    devWarning("EXP3001", text);

    expect(printed).toHaveLength(2);
  });

  it("builds the text only when it will be printed", () => {
    const describe = jest.fn(text);

    devWarning("EXP2001", describe);
    devWarning("EXP2001", describe);

    expect(describe).toHaveBeenCalledTimes(1);
  });

  it("is silent in production", () => {
    process.env.NODE_ENV = "production";
    const describe = jest.fn(text);

    expect(devWarningsEnabled()).toBe(false);
    expect(devWarning("EXP2001", describe)).toBe(false);
    expect(describe).not.toHaveBeenCalled();
    expect(printed).toEqual([]);
  });

  it.each(["off", "false", "0", " OFF "])(
    "is silent when EXPRESSOTS_DEV_WARNINGS is %j",
    (setting) => {
      process.env.EXPRESSOTS_DEV_WARNINGS = setting;

      expect(devWarningsEnabled()).toBe(false);
      expect(devWarning("EXP2001", text)).toBe(false);
      expect(printed).toEqual([]);
    },
  );

  it("is on under test and when the variable says anything else", () => {
    process.env.NODE_ENV = "test";
    process.env.EXPRESSOTS_DEV_WARNINGS = "on";

    expect(devWarningsEnabled()).toBe(true);
  });

  it("can still print a warning that was held back while switched off", () => {
    process.env.EXPRESSOTS_DEV_WARNINGS = "off";
    devWarning("EXP2001", text);
    delete process.env.EXPRESSOTS_DEV_WARNINGS;

    expect(devWarning("EXP2001", text)).toBe(true);
  });
});
