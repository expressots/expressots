// Which origins may use credentials, asked over HTTP of a server
// that runs the real `cors` package as the presets configure it.

import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import type { CorsOptions } from "./interfaces/cors.interface";
import { middlewareResolver } from "./middleware-resolver";
import { Middleware } from "./middleware-service";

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

  it("still lets the api preset answer other origins without them", async () => {
    const middleware = new Middleware();
    middleware.applyPreset("api", { parse: false, logger: false });

    expect(await ask(middleware, UNLISTED)).toEqual({
      origin: UNLISTED,
      credentials: null,
    });
  });

  it("are dropped when no origin is set", async () => {
    const answer = await ask(withCors({ credentials: true }), UNLISTED);

    expect(answer).toEqual({ origin: "*", credentials: null });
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

  it("are refused with a fix that keeps a preset's rate limit", () => {
    expect(() => withCors({ origin: true, credentials: true })).toThrow(
      /overrides of a preset.* add rateLimit: \{ windowMs: 60_000, max: 100 \}/,
    );
  });
});
