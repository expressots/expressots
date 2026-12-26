// What a preset loses when its overrides give `security`, and the warning
// that says so (EXP4010).

import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";
import type { MiddlewareConfig, SecurityConfig } from "./middleware-config";
import { middlewareResolver } from "./middleware-resolver";
import { Middleware } from "./middleware-service";

// What another test file of this process has logged does not count here.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

jest.mock("./middleware-resolver", () => ({
  ...jest.requireActual("./middleware-resolver"),
  middlewareResolver: jest.fn(() => jest.fn()),
}));

const resolver = middlewareResolver as jest.Mock;
const cors = { origin: ["https://app.example.com"] };
const rateLimit = { windowMs: 60_000, max: 100 };

const environment = { ...process.env };
let warn: jest.SpyInstance;

beforeEach(() => {
  resetDevWarnings();
  resolver.mockClear();
  process.env.NODE_ENV = "development";
  delete process.env.EXPRESSOTS_DEV_WARNINGS;
  warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
});

afterEach(() => {
  warn.mockRestore();
  process.env = { ...environment };
  resetDevWarnings();
});

/** Apply `preset` and return the EXP4010 warnings it printed. */
function apply(
  preset: string,
  security?: MiddlewareConfig["security"],
  own?: MiddlewareConfig["security"],
): Array<string> {
  const middleware = new Middleware();
  if (own !== undefined) middleware.definePreset(preset, { security: own });
  middleware.applyPreset(preset, {
    parse: false,
    logger: false,
    ...(security !== undefined && { security }),
  });
  return warn.mock.calls
    .map(([message]) => String(message))
    .filter((message) => message.includes("Code: EXP4010"));
}

const optionsOf = (name: string): Array<unknown> =>
  resolver.mock.calls.filter(([called]) => called === name).map(([, o]) => o);

describe("security in the overrides of a preset", () => {
  it("warns that the api preset's rate limit is dropped, with both ways out", () => {
    expect(apply("api", { cors })).toEqual([
      [
        'The overrides of the "api" preset drop its rate limit.',
        "  Why: security in the overrides replaces the preset's as a whole, so requests are not limited.",
        "  Fix: add to that security rateLimit: { windowMs: 60_000, max: 100 } to keep it, or rateLimit: false if this is meant.",
        "  Code: EXP4010",
      ].join("\n"),
    ]);
  });

  it("applies what it applied before the warning existed", () => {
    apply("api", { cors });

    expect(optionsOf("rateLimit")).toEqual([]);
    expect(optionsOf("helmet")).toEqual([{}]);
    expect(optionsOf("cors")).toEqual([cors]);
  });

  it("takes rateLimit: false as off, without a warning", () => {
    const security: SecurityConfig = { cors, rateLimit: false };

    expect(apply("api", security)).toEqual([]);
    expect(optionsOf("rateLimit")).toEqual([]);
  });

  it("does not warn when the limit is repeated, and applies it", () => {
    expect(apply("api", { cors, rateLimit })).toEqual([]);
    expect(optionsOf("rateLimit")).toEqual([
      expect.objectContaining(rateLimit),
    ]);
  });

  it.each<[string, MiddlewareConfig["security"]]>([
    ["no security", undefined],
    ["another security preset", "standard"],
    ["security: false", false],
  ])("does not warn with %s in the overrides", (_name, security) => {
    expect(apply("api", security)).toEqual([]);
  });

  it.each(["web", "spa", "microservice", "minimal", "development", "graphql"])(
    "does not warn for the %s preset, which has no rate limit",
    (preset) => {
      expect(apply(preset, { cors })).toEqual([]);
    },
  );

  it("names the values of the preset, not those of api", () => {
    expect(apply("production", { cors })[0]).toContain(
      "rateLimit: { windowMs: 60_000, max: 60 } to keep it",
    );
  });

  it("covers the CORS settings in the same warning", () => {
    const [warning, ...others] = apply("production", { headers: "helmet" });

    expect(others).toEqual([]);
    expect(warning).toContain("drop its rate limit and CORS settings.");
    expect(warning).toContain(
      "requests are not limited and CORS allows every origin and header.",
    );
    expect(warning).toContain(
      "cors: { origin: false, credentials: true } to keep it, or cors: true if this is meant.",
    );
    expect(optionsOf("cors")).toEqual([{ origin: true }]);
  });

  it("covers the helmet options and middleware of a custom preset", () => {
    const own: SecurityConfig = {
      headers: { frameguard: false } as SecurityConfig["headers"],
      cors: false,
      custom: [jest.fn()],
    };

    const [warning] = apply("mine", { rateLimit }, own);

    expect(warning).toContain(
      "drop its CORS settings, helmet options and custom middleware.",
    );
    expect(warning).toContain("headers: { frameguard: false } to keep it");
    expect(warning).toContain("the preset's custom to keep it");
    expect(
      apply("other", { cors: true, headers: "helmet", custom: [] }, own),
    ).toHaveLength(1); // the one of "mine"
  });

  it("shows nothing of options that are not plain data", () => {
    class Store {
      url = "redis://user:hunter2@cache";
    }
    const own = { rateLimit: { max: 5, store: new Store() } };

    const [warning] = apply("mine", { cors }, own);

    expect(warning).toContain("add to that security the preset's rateLimit");
    expect(warning).not.toContain("hunter2");
  });

  it("warns once per start for a preset", () => {
    apply("api", { cors });

    expect(apply("api", { cors })).toHaveLength(1);
  });

  it.each([
    ["NODE_ENV", "production"],
    ["NODE_ENV", "staging"],
    ["NODE_ENV", "test"],
    ["EXPRESSOTS_DEV_WARNINGS", "off"],
  ])("warns with %s=%s too", (name, value) => {
    process.env[name] = value;

    expect(apply("api", { cors })).toHaveLength(1);
  });
});
