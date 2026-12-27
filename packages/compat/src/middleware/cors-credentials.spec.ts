// Which origins may use credentials, asked over HTTP of a server
// that runs the real `cors` package as the presets configure it.

import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import type { CorsOptions } from "./interfaces/cors.interface";
import { middlewareResolver } from "./middleware-resolver";
import { Middleware } from "./middleware-service";
import type { SecurityConfig, SecurityPreset } from "./middleware-config";
import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";

const LISTED = "https://app.example.com";
const UNLISTED = "https://other.example.net";

async function ask(
  middleware: Middleware,
  origin: string,
  method = "GET",
): Promise<{ origin: string | null; credentials: string | null }> {
  const entry = middleware
    .getMiddlewarePipeline()
    .find(({ name }) => name === "cors");
  const cors = entry?.middleware as
    | ((...args: [...Parameters<RequestListener>, () => void]) => void)
    | undefined;
  const server = createServer((req, res) => {
    const answer = (): void => void res.end("ok");
    if (cors) cors(req, res, answer);
    else answer();
  }).listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      method,
      headers: { origin, "access-control-request-method": "GET" },
    });
    return {
      origin: response.headers.get("access-control-allow-origin"),
      credentials: response.headers.get("access-control-allow-credentials"),
    };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

function withCors(cors: CorsOptions): Middleware {
  const middleware = new Middleware();
  middleware.applyPreset("api", {
    parse: false,
    logger: false,
    security: { headers: false, cors },
  });
  return middleware;
}

const code = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
};

describe("CORS credentials", () => {
  it.each([
    "api",
    "web",
    "spa",
    "microservice",
    "graphql",
    "minimal",
    "development",
    "production",
  ])("are not allowed by the %s preset", async (preset) => {
    const middleware = new Middleware();
    middleware.applyPreset(preset, { parse: false, logger: false });

    for (const method of ["GET", "OPTIONS"]) {
      expect((await ask(middleware, UNLISTED, method)).credentials).toBeNull();
    }
  });

  it.each(["standard", "strict", "api", "minimal", "relaxed"] as const)(
    "are not allowed by the %s security preset",
    async (preset) => {
      const middleware = new Middleware();
      middleware.security(preset);

      expect((await ask(middleware, UNLISTED)).credentials).toBeNull();
    },
  );

  it("still lets the relaxed preset answer other origins without them", async () => {
    const middleware = new Middleware();
    middleware.security("relaxed");

    expect(await ask(middleware, UNLISTED)).toEqual({
      origin: UNLISTED,
      credentials: null,
    });
  });

  it("are dropped when no origin is set", async () => {
    const answer = await ask(withCors({ credentials: true }), UNLISTED);

    expect(answer).toEqual({ origin: null, credentials: null });
  });

  it.each<[string, CorsOptions["origin"]]>([
    ["a list", [LISTED]],
    ["a pattern", /^https:\/\/app\.example\.com$/g],
    ["a function", (origin, callback) => callback(null, origin === LISTED)],
  ])("keep working with %s of origins", async (_name, origin) => {
    const middleware = withCors({ origin, credentials: true });

    expect(await ask(middleware, LISTED)).toEqual({
      origin: LISTED,
      credentials: "true",
    });
    expect((await ask(middleware, UNLISTED)).origin).toBeNull();
  });

  it("keep working with one origin", async () => {
    const middleware = withCors({ origin: LISTED, credentials: true });

    expect(await ask(middleware, UNLISTED)).toEqual({
      origin: LISTED,
      credentials: "true",
    });
  });

  const anyOrigin: Array<[string, CorsOptions["origin"]]> = [
    ["true", true],
    ["*", "*"],
    ["a list with true", [LISTED, true]],
    ["a pattern for everything", /.*/],
    ["a pattern for every https site", /^https:\/\//],
  ];

  it.each(anyOrigin)("are refused with origin %s", (_name, origin) => {
    const cors = { origin, credentials: true };

    expect(code(() => withCors(cors))).toBe("EXP4005");
    expect(code(() => new Middleware().security({ cors }))).toBe("EXP4005");
    expect(code(() => middlewareResolver("cors", cors))).toBe("EXP4005");
  });

  it("are refused in a custom preset, naming the fix", () => {
    const middleware = new Middleware();
    middleware.definePreset("mine", {
      security: { cors: { origin: true, credentials: true } },
    });

    expect(() => middleware.applyPreset("mine")).toThrow(
      /list the allowed origins: .*Code: EXP4005/s,
    );
  });
});

describe("an application that names no origin", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    resetDevWarnings();
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    resetDevWarnings();
  });
  const lines = (): number =>
    warn.mock.calls.filter(([text]) => String(text).endsWith("Code: EXP4021"))
      .length;

  it.each<[string, (middleware: Middleware) => void]>([
    ["security()", (m) => m.security()],
    ["cors without origin", (m) => m.security({ cors: { maxAge: 60 } })],
    ["cors: null", (m) => m.security({ cors: null as never })],
    ["the standard preset", (m) => m.security("standard")],
    ["the api preset", (m) => m.security("api")],
    ["the minimal preset", (m) => m.security("minimal")],
    ["the graphql preset", (m) => m.applyPreset("graphql", { parse: false })],
    ["middlewareResolver()", () => middlewareResolver("cors")],
    ["middlewareResolver() with {}", () => middlewareResolver("cors", {})],
  ])("is told once: %s", (_name, configure) => {
    configure(new Middleware());
    configure(new Middleware());

    expect(lines()).toBe(1);
  });

  it.each<[string, SecurityConfig | SecurityPreset]>([
    ["strict", "strict"],
    ["relaxed", "relaxed"],
    ["cors: false", { cors: false }],
    ["cors: true", { cors: true }],
    ["origin: false", { cors: { origin: false } }],
    ["an empty list", { cors: { origin: [] } }],
    ["*", { cors: { origin: "*" } }],
    ["a list", { cors: { origin: [LISTED] } }],
  ])("is not told with %s", (_name, config) => {
    new Middleware().security(config);

    expect(lines()).toBe(0);
  });

  it.each([
    [undefined, "undefined", "not set"],
    [null, "null", "not set"],
    ["", "an empty string", "empty"],
  ])("is told that the origin %j has no value", (origin, named, variable) => {
    new Middleware().security({
      cors: { origin: origin as undefined, credentials: true },
    });

    expect(lines()).toBe(1);
    expect(warn.mock.calls.flat().join()).toContain(
      `was given a cors.origin that is ${named}, for example because an environment variable is ${variable}, and that allows no other origin.`,
    );
  });

  it("is not told when CORS was set before", () => {
    const middleware = new Middleware();
    middleware.security({ cors: { origin: [LISTED] } });
    middleware.security("api");

    expect(lines()).toBe(0);
  });

  it("gets options per request from a function, as the package does", async () => {
    const options = (_req: unknown, done: (e: null, o: object) => void): void =>
      done(null, { origin: LISTED });

    expect(middlewareResolver("cors", options)).toEqual(expect.any(Function));
    expect(lines()).toBe(0);
  });
});
