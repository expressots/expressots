// `EXPRESSOTS_LOG=json`: structured output in any environment, chosen by
// whoever runs the process and not by the project's code.

import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { BannerGenerator } from "./logger.banner";
import { getDefaultLoggerConfig } from "./logger.config";
import { formatGroupedProd, formatProd } from "./logger.formatter";
import { ConsoleTransport } from "./transports/console.transport";
import { createLogEntry } from "./utils/log-entry";
import { logFormatFromEnv } from "./utils/log-format";
import { LogLevel } from "./utils/log-levels";

const environment = { ...process.env };

beforeEach(() => {
  process.env.NODE_ENV = "development";
  delete process.env.EXPRESSOTS_LOG;
  delete process.env.NO_COLOR;
  delete process.env.FORCE_COLOR;
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...environment };
});

/** What a transport wrote through the console, as lines. */
function captureConsole(): Array<string> {
  const written: Array<string> = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    jest
      .spyOn(console, method)
      .mockImplementation((...args: Array<unknown>) => {
        written.push(args.join(" "));
      });
  }
  return written;
}

/** What the banner wrote to standard output. */
function captureStdout(): { text: () => string } {
  let text = "";
  jest
    .spyOn(process.stdout, "write")
    .mockImplementation((chunk: string | Uint8Array): boolean => {
      text += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
      return true;
    });
  return { text: () => text };
}

describe("logFormatFromEnv", () => {
  it.each(["json", "JSON", " Json "])("reads %j as json", (value) => {
    process.env.EXPRESSOTS_LOG = value;

    expect(logFormatFromEnv()).toBe("json");
  });

  it.each([undefined, "", "pretty", "true", "1"])(
    "has no preference for %j",
    (value) => {
      if (value === undefined) delete process.env.EXPRESSOTS_LOG;
      else process.env.EXPRESSOTS_LOG = value;

      expect(logFormatFromEnv()).toBeUndefined();
    },
  );
});

describe("the default logger configuration", () => {
  it("stays pretty in development without the variable", () => {
    expect(getDefaultLoggerConfig()).toMatchObject({
      structured: false,
      colors: true,
      pretty: true,
    });
  });

  it("is structured in development with the variable", () => {
    process.env.EXPRESSOTS_LOG = "json";

    expect(getDefaultLoggerConfig()).toMatchObject({
      structured: true,
      colors: false,
      pretty: false,
    });
  });

  it("is structured in production either way", () => {
    process.env.NODE_ENV = "production";

    expect(getDefaultLoggerConfig().structured).toBe(true);
  });
});

describe("the console transport", () => {
  const entry = () =>
    createLogEntry(LogLevel.INFO, "user created", { context: "users" });

  it("writes text in development without the variable", () => {
    const written = captureConsole();

    ConsoleTransport.forDevelopment().log(entry());

    expect(written).toHaveLength(1);
    expect(() => JSON.parse(written[0])).toThrow();
    expect(written[0]).toContain("user created");
  });

  it("writes one JSON object with the variable, even from forDevelopment()", () => {
    process.env.EXPRESSOTS_LOG = "json";
    const written = captureConsole();

    ConsoleTransport.forDevelopment().log(entry());

    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0])).toMatchObject({
      level: "INFO",
      message: "user created",
      context: "users",
    });
  });

  it("lets the variable win over options that ask for text and colour", () => {
    process.env.EXPRESSOTS_LOG = "json";
    const written = captureConsole();

    new ConsoleTransport({ structured: false, colors: true, pretty: true }).log(
      entry(),
    );

    expect(JSON.parse(written[0]).message).toBe("user created");
    expect(written[0]).not.toContain("\u001b[");
  });
});

describe("the framework code in structured output", () => {
  it("comes from a development warning's message", () => {
    const line = formatProd(
      createLogEntry(
        LogLevel.WARN,
        "@body() is undefined in UserController.create.\n  Fix: call this.Middleware.parse().\n  Code: EXP2001",
        { context: "dev-warning" },
      ),
    );

    expect(JSON.parse(line).code).toBe("EXP2001");
    expect(line.split("\n")).toHaveLength(1);
  });

  it("comes from a logged framework error", () => {
    const error = new FrameworkError(
      "No matching bindings found for serviceIdentifier: Mailer",
      "EXP1001",
    );

    const line = formatProd(
      createLogEntry(LogLevel.ERROR, "startup failed", { error }),
    );

    expect(JSON.parse(line).code).toBe("EXP1001");
  });

  it("is carried by a grouped entry too", () => {
    const representative = createLogEntry(
      LogLevel.WARN,
      "Validation skipped.\n  Code: EXP3002",
    );

    const line = formatGroupedProd({
      representative,
      count: 3,
      firstOccurrence: new Date(0),
      lastOccurrence: new Date(1000),
      entries: [representative],
      groupKey: "validation-skipped",
    });

    expect(JSON.parse(line)).toMatchObject({ code: "EXP3002", count: 3 });
  });

  it("is absent from an ordinary line", () => {
    const withErrorCode = Object.assign(new Error("connect failed"), {
      code: "ECONNREFUSED",
    });

    expect(
      JSON.parse(formatProd(createLogEntry(LogLevel.INFO, "user created"))),
    ).not.toHaveProperty("code");
    expect(
      JSON.parse(
        formatProd(
          createLogEntry(LogLevel.ERROR, "db down", { error: withErrorCode }),
        ),
      ),
    ).not.toHaveProperty("code");
    expect(
      JSON.parse(
        formatProd(
          createLogEntry(LogLevel.INFO, "Code: EXP2001 was mentioned"),
        ),
      ),
    ).not.toHaveProperty("code");
  });
});

describe("the startup banner", () => {
  const metrics = { controllers: 2, providers: 5, routes: 7 } as never;
  const appInfo = { appName: "Orders", appVersion: "1.2.0" } as never;

  it("is one JSON line with the variable, whatever the style", () => {
    process.env.EXPRESSOTS_LOG = "json";

    for (const style of ["full", "compact", "minimal"] as const) {
      const stdout = captureStdout();

      new BannerGenerator({ style }).display(
        3000,
        "development",
        appInfo,
        metrics,
      );

      const lines = stdout.text().split("\n").filter(Boolean);
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0])).toMatchObject({
        level: "INFO",
        context: "app",
        message: expect.stringMatching(
          /^ExpressoTS v\S+ started on port 3000$/,
        ),
        data: {
          app: "Orders",
          appVersion: "1.2.0",
          environment: "development",
          port: 3000,
          controllers: 2,
          providers: 5,
          routes: 7,
          node: process.version,
          startupMs: expect.any(Number),
          heapUsedBytes: expect.any(Number),
        },
      });
      jest.restoreAllMocks();
    }
  });

  it("stays silent with the variable when the style is none", () => {
    process.env.EXPRESSOTS_LOG = "json";
    const stdout = captureStdout();

    new BannerGenerator({ style: "none" }).display(3000, "development");

    expect(stdout.text()).toBe("");
  });

  it("writes no colour codes when colour is off", () => {
    process.env.NO_COLOR = "1";

    for (const style of ["full", "compact", "minimal"] as const) {
      const stdout = captureStdout();

      new BannerGenerator({ style }).display(
        3000,
        "development",
        appInfo,
        metrics,
      );

      expect(stdout.text()).toContain("3000");
      expect(stdout.text()).not.toContain("\u001b[");
      jest.restoreAllMocks();
    }
  });

  it("is one JSON line in production, where output goes to a log collector", () => {
    process.env.NODE_ENV = "production";
    const stdout = captureStdout();

    new BannerGenerator({ style: "full" }).display(
      3000,
      "production",
      appInfo,
      metrics,
    );

    const line = JSON.parse(stdout.text());
    expect(line.data).toMatchObject({ environment: "production", port: 3000 });
  });

  it("is text in production with EXPRESSOTS_LOG=text, without colour, as the log is", () => {
    process.env.NODE_ENV = "production";
    process.env.EXPRESSOTS_LOG = "text";
    expect(getDefaultLoggerConfig()).toMatchObject({
      structured: false,
      pretty: true,
      colors: false,
      redaction: { enabled: true },
    });
    const stdout = captureStdout();

    new BannerGenerator({ style: "compact" }).display(
      3000,
      "production",
      appInfo,
      metrics,
    );

    expect(stdout.text()).toContain("Environment: production");
    expect(stdout.text()).not.toContain("\u001b[");
  });

  it("keeps its colours when colour is asked for", () => {
    process.env.FORCE_COLOR = "1";
    const stdout = captureStdout();

    new BannerGenerator({ style: "compact" }).display(
      3000,
      "development",
      appInfo,
      metrics,
    );

    expect(stdout.text()).toContain("\u001b[");
  });
});
