// Development warnings: printed once, with a code and a fix, and never in
// production. Startup warnings: the same in every environment.

import { Logger } from "../provider/logger/logger.provider";
import {
  devWarning,
  devWarningsEnabled,
  printedDevWarnings,
  resetDevWarnings,
  startupWarning,
} from "./dev-warning";

// What another test file of this process has logged does not count here.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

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

describe("startupWarning", () => {
  const environment = { ...process.env };
  const text = () => ({
    summary: "helmet is not installed.",
    details: { fix: "run npm install helmet." },
  });
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetDevWarnings();
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
  });

  afterEach(() => {
    resetDevWarnings();
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  it.each(["production", "staging", "development", "test"])(
    "is logged once with NODE_ENV=%s, whatever EXPRESSOTS_DEV_WARNINGS says",
    (name) => {
      process.env.NODE_ENV = name;
      process.env.EXPRESSOTS_DEV_WARNINGS = "off";

      expect(startupWarning("EXP4011", text)).toBe(true);
      expect(startupWarning("EXP4011", text)).toBe(false);
      expect(warn.mock.calls).toEqual([
        [
          "helmet is not installed.\n  Fix: run npm install helmet.\n  Code: EXP4011",
          "startup-warning",
        ],
      ]);
    },
  );

  // Jest gives every test file its own copy of the framework.
  it.each([
    ["test", 1],
    ["development", 2],
  ])(
    "with NODE_ENV=%s two copies of the framework log it %i time(s)",
    async (name, times) => {
      process.env.NODE_ENV = name;
      startupWarning("EXP4011", text);

      jest.resetModules();
      const { Logger: OtherLogger } =
        await import("../provider/logger/logger.provider");
      const otherWarn = jest
        .spyOn(OtherLogger.prototype, "warn")
        .mockImplementation();
      const other = await import("./dev-warning");
      other.startupWarning("EXP4011", text);

      expect(warn.mock.calls.length + otherWarn.mock.calls.length).toBe(times);
      // A check run lists it, logged or not.
      expect(other.printedDevWarnings()).toEqual([
        { code: "EXP4011", summary: text().summary, ...text().details },
      ]);
      expect(printedDevWarnings()).toHaveLength(1);
      other.resetDevWarnings();
    },
  );
});
