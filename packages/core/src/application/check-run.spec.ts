// The pieces of a check run that live in core: recognising one, turning
// what went wrong into a report, and writing the report where a tool
// asked for it.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { devWarning, resetDevWarnings } from "../diagnostics/dev-warning";
import { FrameworkError } from "../diagnostics/framework-error";
import { Logger } from "../provider/logger/logger.provider";
import {
  describeCheckFailure,
  isCheckRun,
  reportCheckResult,
  reportEscapedError,
  resetCheckReport,
} from "./check-run";

const environment = { ...process.env };
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-run-"));
  delete process.env.EXPRESSOTS_CHECK;
  delete process.env.EXPRESSOTS_CHECK_RESULT;
  resetCheckReport();
});

afterEach(() => {
  process.env = { ...environment };
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("isCheckRun", () => {
  it.each(["1", "true", " TRUE "])("is on for %j", (value) => {
    process.env.EXPRESSOTS_CHECK = value;

    expect(isCheckRun()).toBe(true);
  });

  it.each([undefined, "", "0", "false", "yes"])("is off for %j", (value) => {
    if (value !== undefined) process.env.EXPRESSOTS_CHECK = value;

    expect(isCheckRun()).toBe(false);
  });
});

describe("describeCheckFailure", () => {
  it("keeps a framework error's code and structured details", () => {
    const error = new FrameworkError(
      "No matching bindings found for serviceIdentifier: Mailer",
      "EXP1001",
      {
        requestedBy: "UserService (constructor argument 0)",
        dependencyChain: ["UserController", "UserService", "Mailer"],
        fix: "add @provide(Mailer) to the Mailer class.",
      },
    );

    expect(describeCheckFailure(error)).toEqual({
      name: "FrameworkError",
      code: "EXP1001",
      summary: "No matching bindings found for serviceIdentifier: Mailer",
      message: error.message,
      requestedBy: "UserService (constructor argument 0)",
      dependencyChain: ["UserController", "UserService", "Mailer"],
      fix: "add @provide(Mailer) to the Mailer class.",
    });
  });

  it("describes any other error by its name and message", () => {
    const error = new TypeError("config.database is undefined\n    at boot");

    expect(describeCheckFailure(error)).toEqual({
      name: "TypeError",
      summary: "config.database is undefined",
      message: "config.database is undefined\n    at boot",
    });
  });

  it("keeps a string code another error carries", () => {
    const error = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    });

    expect(describeCheckFailure(error).code).toBe("ECONNREFUSED");
  });

  it("describes a thrown value that is not an error", () => {
    expect(describeCheckFailure("out of cheese")).toEqual({
      name: "Error",
      summary: "out of cheese",
      message: "out of cheese",
    });
  });
});

describe("reportCheckResult", () => {
  it("writes the outcome as JSON to the file the variable names", () => {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK_RESULT = file;

    reportCheckResult({ ok: true, controllers: 3, routes: 9, providers: 12 });

    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({
      ok: true,
      controllers: 3,
      routes: 9,
      providers: 12,
    });
  });

  it("adds the development warnings that were printed, as data", () => {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK_RESULT = file;
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    const details = { why: "no schema is named.", fix: "name it." };

    try {
      devWarning("EXP3001", () => ({ summary: "A.b is unchecked.", details }));
      reportCheckResult({ ok: true, routes: 1 });
    } finally {
      warn.mockRestore();
      resetDevWarnings();
    }

    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({
      ok: true,
      routes: 1,
      warnings: [{ code: "EXP3001", summary: "A.b is unchecked.", ...details }],
    });
  });

  it("adds none when development warnings are switched off", () => {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK_RESULT = file;
    process.env.EXPRESSOTS_DEV_WARNINGS = "off";

    devWarning("EXP3001", () => ({ summary: "A.b is unchecked." }));
    reportCheckResult({ ok: true, routes: 1 });

    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({
      ok: true,
      routes: 1,
    });
  });

  it("keeps the first outcome when a failure is caught twice", () => {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK_RESULT = file;

    reportCheckResult({
      ok: false,
      error: { name: "Error", summary: "first", message: "first" },
    });
    reportCheckResult({
      ok: false,
      error: { name: "Error", summary: "second", message: "second" },
    });

    expect(JSON.parse(fs.readFileSync(file, "utf-8")).error.summary).toBe(
      "first",
    );
  });

  it("writes nothing when no file was asked for", () => {
    reportCheckResult({ ok: true });

    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("does not throw when the file cannot be written", () => {
    process.env.EXPRESSOTS_CHECK_RESULT = path.join(
      dir,
      "no-such-folder",
      "result.json",
    );

    expect(() => reportCheckResult({ ok: true })).not.toThrow();
  });
});

describe("reportEscapedError", () => {
  it("records a framework error, with its code and its fix", () => {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK_RESULT = file;

    reportEscapedError(
      new FrameworkError("X is registered twice.", "EXP4009", {
        fix: "remove @provide(X).",
      }),
    );

    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toMatchObject({
      ok: false,
      error: { code: "EXP4009", fix: "remove @provide(X)." },
    });
  });

  it("leaves any other error to what the process prints", () => {
    process.env.EXPRESSOTS_CHECK_RESULT = path.join(dir, "result.json");

    reportEscapedError(new TypeError("x is not a function"));

    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
