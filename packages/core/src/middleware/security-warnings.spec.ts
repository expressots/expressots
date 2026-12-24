// What security() says when a package it uses is not installed (EXP4011), and
// about the option nothing reads (EXP4012).

import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";
import type { SecurityConfig } from "./middleware-config";
import {
  clearMiddlewareCache,
  middlewareResolver,
} from "./middleware-resolver";
import { Middleware } from "./middleware-service";

// What is installed is for each test to say, and not for this repository. The
// adapter's security-warnings.spec.ts starts applications without them.
const installed = new Set<string>();
jest.mock("./middleware-resolver", () => {
  const actual = jest.requireActual("./middleware-resolver");
  return {
    ...actual,
    isPackageAvailable: (name: string) => installed.has(name),
    // helmet is not installed here, so the real one can be asked for it.
    middlewareResolver: (name: string) =>
      name === "helmet" ? actual.middlewareResolver(name) : null,
  };
});

const environment = { ...process.env };
const only = { headers: false, cors: false } as const;
let warn: jest.SpyInstance;

beforeEach(() => {
  resetDevWarnings();
  clearMiddlewareCache();
  installed.clear();
  process.env.NODE_ENV = "production";
  warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...environment };
  resetDevWarnings();
  clearMiddlewareCache();
});

const logged = (code: string): Array<string> =>
  warn.mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.endsWith(`Code: ${code}`));

describe("a package that is not installed", () => {
  it("names every missing package in one warning, with the command", () => {
    new Middleware().security("api");

    expect(logged("EXP4011")).toEqual([
      [
        "helmet, cors and express-rate-limit are not installed, so responses have no security headers, the CORS settings are not applied and requests are not limited.",
        `  Why: this.Middleware.security(), or a preset, asks for them, and looks in the folder the application was started in, ${process.cwd()}.`,
        "  Fix: run npm install helmet cors express-rate-limit in the application's folder and start it from there, or write headers: false, cors: false, rateLimit: false in security if this is meant.",
        "  Code: EXP4011",
      ].join("\n"),
    ]);
  });

  it.each<[string, SecurityConfig, string]>([
    ["helmet", { cors: false }, "headers: false"],
    ["cors", { headers: false }, "cors: false"],
    ["express-rate-limit", { ...only, rateLimit: true }, "rateLimit: false"],
  ])("names %s alone", (name, config, meant) => {
    new Middleware().security(config);

    const [warning, ...others] = logged("EXP4011");
    expect(others).toEqual([]);
    expect(warning).toContain(`${name} is not installed, so `);
    expect(warning).toContain(`run npm install ${name} in`);
    expect(warning).toContain(`or write ${meant} in security`);
  });

  it("leaves out one that is installed", () => {
    installed.add("cors");

    new Middleware().security({ rateLimit: true });

    expect(logged("EXP4011")[0]).toContain(
      "helmet and express-rate-limit are not installed",
    );
  });

  it("says nothing about what is switched off", () => {
    new Middleware().security({ ...only, rateLimit: false });

    expect(warn).not.toHaveBeenCalled();
  });

  it("names a package once, and one asked for later on its own", () => {
    new Middleware().security({ cors: false });
    new Middleware().security({ cors: false });
    new Middleware().security({ cors: false, rateLimit: true });

    expect(logged("EXP4011").map((text) => text.split(" is ")[0])).toEqual([
      "helmet",
      "express-rate-limit",
    ]);
  });

  it("warns when the resolver is asked for one directly", () => {
    expect(middlewareResolver("helmet")).toBeNull();

    expect(logged("EXP4011")).toHaveLength(1);
  });

  it("is not in the list shown after the banner too", () => {
    const middleware = new Middleware();

    middleware.security();

    expect(
      middleware.getStartupLogs().filter(({ type }) => type === "warn"),
    ).toEqual([]);
  });
});

describe("the csrf option", () => {
  it.each<[string, SecurityConfig["csrf"]]>([
    ["true", true],
    ["settings", { cookie: "csrf" }],
  ])("says once that it does nothing, given %s", (_name, csrf) => {
    new Middleware().security({ ...only, csrf });
    new Middleware().security({ ...only, csrf });

    expect(logged("EXP4012")).toEqual([
      [
        "The csrf option of security() does nothing: requests are not checked for CSRF.",
        "  Why: ExpressoTS has no CSRF protection of its own, and nothing reads the option.",
        "  Fix: add a CSRF package with this.Middleware.addMiddleware(), or set cookies with SameSite and check the Origin header of requests that change data. Then remove csrf.",
        "  Code: EXP4012",
      ].join("\n"),
    ]);
  });

  it.each<[string, SecurityConfig["csrf"]]>([
    ["left out", undefined],
    ["false", false],
    ["enabled: false", { enabled: false }],
  ])("says nothing when it is %s", (_name, csrf) => {
    new Middleware().security({ ...only, csrf });

    expect(warn).not.toHaveBeenCalled();
  });
});
