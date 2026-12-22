/**
 * cors() and secureHeaders(), checked through an application. As
 * behaviour.spec.ts, this file runs on Node, Bun and Deno, there also over
 * HTTP through the Node adapter, and inside workerd against the built package.
 */

import { HttpError, micro, type MicroApp } from "@expressots/micro";
import { cors, secureHeaders, type CorsOptions } from "@expressots/micro/middleware";

type Call = (app: MicroApp, path: string, init?: RequestInit) => Promise<Response>;

const call: Call =
  (globalThis as { microCall?: Call }).microCall ??
  ((app, path, init) => app.handler(new Request(`https://example.test${path}`, init)));

const APP = "https://app.example.com";
const EVIL = "https://evil.example";

const withCors = (options?: Partial<CorsOptions>): MicroApp =>
  micro({ environment: "production" })
    .use(cors({ origin: "*", ...options }))
    .get("/users", () => [{ id: 1 }])
    .post("/users", async (request, ctx) => ctx.body())
    .get("/missing", () => {
      throw new HttpError(404, "No such user");
    });

const from = (origin: string): RequestInit => ({ headers: { origin } });
const preflight = (origin: string, method = "PUT"): RequestInit => ({
  method: "OPTIONS",
  headers: {
    origin,
    "access-control-request-method": method,
    "access-control-request-headers": "x-anything",
  },
});

/** The response's CORS headers and Vary, without Node's own additions. */
function granted(response: Response): Record<string, string> {
  const out: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    if (name.startsWith("access-control-") || name === "vary") out[name] = value;
  });
  return out;
}

describe("cors()", () => {
  it("with any origin lets any site read, never with credentials and never echoing the origin", async () => {
    const app = withCors();
    const response = await call(app, "/users", from(EVIL));
    expect(await response.json()).toEqual([{ id: 1 }]);
    expect(granted(response)).toEqual({ "access-control-allow-origin": "*" });
  });

  it("answers a preflight itself, with its own methods and headers and not the ones asked for", async () => {
    const response = await call(withCors(), "/users", preflight(EVIL));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(granted(response)).toEqual({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
      "access-control-allow-headers": "Content-Type, Authorization, X-Requested-With",
      "access-control-max-age": "600",
    });
  });

  it("allows one origin with credentials, the same headers whoever asks", async () => {
    const app = withCors({ origin: APP, credentials: true, exposedHeaders: ["X-Total"] });
    const expected = {
      "access-control-allow-origin": APP,
      "access-control-allow-credentials": "true",
      "access-control-expose-headers": "X-Total",
      vary: "Origin",
    };
    expect(granted(await call(app, "/users", from(APP)))).toEqual(expected);
    expect(granted(await call(app, "/users", from(EVIL)))).toEqual(expected);
    expect(granted(await call(app, "/users", preflight(APP)))).toEqual({
      "access-control-allow-origin": APP,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
      "access-control-allow-headers": "Content-Type, Authorization, X-Requested-With",
      "access-control-max-age": "600",
      vary: "Origin",
    });
  });

  it.each([
    ["a list", [APP, "https://admin.example.com"]],
    ["a function", (origin: string) => origin.endsWith(".example.com")],
  ])("with %s names the origin asked for only when it is allowed", async (_, origin) => {
    const app = withCors({ origin, credentials: true });
    expect(granted(await call(app, "/users", from(APP)))).toEqual({
      "access-control-allow-origin": APP,
      "access-control-allow-credentials": "true",
      vary: "Origin",
    });
    // A cache must not hand either answer to the other origin.
    expect(granted(await call(app, "/users", from(EVIL)))).toEqual({ vary: "Origin" });
    expect(granted(await call(app, "/users"))).toEqual({ vary: "Origin" });
    expect(
      (await call(app, "/users", preflight(APP))).headers.get("access-control-allow-origin"),
    ).toBe(APP);
    expect(granted(await call(app, "/users", preflight(EVIL)))).toEqual({ vary: "Origin" });
  });

  it("allows nobody when the function answers with a promise", async () => {
    const origin = (async () => true) as unknown as (origin: string) => boolean;
    expect(granted(await call(withCors({ origin }), "/users", from(EVIL)))).toEqual({
      vary: "Origin",
    });
  });

  it("covers the answers no handler returns: an error and a missing route", async () => {
    const app = withCors({ origin: APP });
    for (const path of ["/missing", "/nowhere"]) {
      const response = await call(app, path, from(APP));
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/problem+json");
      expect(granted(response)).toEqual({ "access-control-allow-origin": APP, vary: "Origin" });
    }
  });

  it("covers what an error handler answers, a response with fixed headers included", async () => {
    const app = withCors().setErrorHandler(() =>
      Response.redirect("https://example.test/login", 303),
    );
    const response = await call(app, "/missing", { ...from(APP), redirect: "manual" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://example.test/login");
    expect(granted(response)).toEqual({ "access-control-allow-origin": "*" });
  });

  it("leaves a plain OPTIONS request to the router", async () => {
    const response = await call(withCors(), "/users", { method: "OPTIONS" });
    expect(response.status).toBe(200);
    expect(response.headers.get("allow")).toBe("GET,HEAD,POST");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("keeps a policy the handler sets, unmixed with its own, and adds to its Vary", async () => {
    const app = micro()
      .use(cors({ origin: APP, credentials: true }))
      .get(
        "/feed",
        () =>
          new Response("feed", {
            headers: { "access-control-allow-origin": "https://other.example", vary: "Accept" },
          }),
      );
    expect(granted(await call(app, "/feed", from(APP)))).toEqual({
      "access-control-allow-origin": "https://other.example",
      vary: "Accept, Origin",
    });
  });

  it("takes other methods, headers and a max-age, methods in any case", async () => {
    const app = withCors({ methods: ["get", "patch"], allowedHeaders: ["X-Key"], maxAge: 0 });
    expect(granted(await call(app, "/users", preflight(APP)))).toEqual({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, PATCH",
      "access-control-allow-headers": "X-Key",
      "access-control-max-age": "0",
    });
  });

  it("takes the origin of an app shell, whose scheme is not http", async () => {
    const origin = "capacitor://localhost";
    const response = await call(withCors({ origin }), "/users", from(origin));
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  });
});

/** What is sent with no options. */
const DEFAULTS = {
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
};

/** What helmet 8.1 sends with no options. */
const HELMET = {
  "content-security-policy":
    "default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "origin-agent-cluster": "?1",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-dns-prefetch-control": "off",
  "x-download-options": "noopen",
  "x-frame-options": "SAMEORIGIN",
  "x-permitted-cross-domain-policies": "none",
  "x-xss-protection": "0",
};

/** The response's headers, without those of the body and the connection. */
function security(response: Response): Record<string, string> {
  const out: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    if (!/^(content-(type|length)|date|connection|keep-alive|transfer-encoding)$/.test(name))
      out[name] = value;
  });
  return out;
}

describe("secureHeaders()", () => {
  it("sends its four headers on a value, a Response, an error and a missing route", async () => {
    const app = micro({ environment: "production" })
      .use(secureHeaders())
      .get("/value", () => ({ ok: true }))
      .get("/response", () => new Response("ok"))
      .get("/error", () => {
        throw new Error("boom");
      });
    const quiet = console.error;
    console.error = () => undefined;
    try {
      for (const path of ["/value", "/response", "/error", "/nowhere"]) {
        expect([path, security(await call(app, path))]).toEqual([path, DEFAULTS]);
      }
    } finally {
      console.error = quiet;
    }
  });

  it("keeps a header the handler sets, such as a policy with a nonce", async () => {
    const app = micro()
      .use(secureHeaders())
      .get(
        "/",
        () => new Response("", { headers: { "content-security-policy": "script-src 'nonce-a1'" } }),
      );
    expect(security(await call(app, "/"))).toEqual({
      ...DEFAULTS,
      "content-security-policy": "script-src 'nonce-a1'",
    });
  });

  it("sends every header helmet does when each is given its value", async () => {
    const app = micro()
      .use(
        secureHeaders({
          contentSecurityPolicy: {},
          crossOriginOpenerPolicy: "same-origin",
          originAgentCluster: "?1",
          strictTransportSecurity: "max-age=31536000; includeSubDomains",
          xDnsPrefetchControl: "off",
          xDownloadOptions: "noopen",
          xPermittedCrossDomainPolicies: "none",
          xXssProtection: "0",
        }),
      )
      .get("/", () => ({ ok: true }));
    expect(security(await call(app, "/"))).toEqual(HELMET);
  });

  it("changes a header, leaves one out and adds one", async () => {
    const app = micro()
      .use(
        secureHeaders({
          xFrameOptions: "DENY",
          referrerPolicy: false,
          permissionsPolicy: "camera=()",
        }),
      )
      .get("/", () => ({ ok: true }));
    const { "referrer-policy": _, ...rest } = DEFAULTS;
    expect(security(await call(app, "/"))).toEqual({
      ...rest,
      "x-frame-options": "DENY",
      "permissions-policy": "camera=()",
    });
  });

  it("changes directives of helmet's policy, and can only report", async () => {
    const app = micro()
      .use(
        secureHeaders({
          contentSecurityPolicy: {
            directives: {
              scriptSrc: ["'self'", "https://cdn.example.com"],
              connectSrc: "'self' https://api.example.com",
              upgradeInsecureRequests: null,
            },
            reportOnly: true,
          },
        }),
      )
      .get("/", () => ({ ok: true }));
    const { headers } = await call(app, "/");
    expect(headers.has("content-security-policy")).toBe(false);
    expect(headers.get("content-security-policy-report-only")).toBe(
      "default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self' https://cdn.example.com;script-src-attr 'none';style-src 'self' https: 'unsafe-inline';connect-src 'self' https://api.example.com",
    );
  });

  it("works with cors() in either order, and on HEAD and 204", async () => {
    for (const list of [
      [cors({ origin: "*" }), secureHeaders()],
      [secureHeaders(), cors({ origin: "*" })],
    ]) {
      const app = micro()
        .use(...list)
        .get("/", () => ({ ok: true }))
        .delete("/", () => undefined);
      for (const method of ["GET", "HEAD", "DELETE"]) {
        const response = await call(app, "/", { ...from(APP), method });
        expect(response.status).toBe(method === "DELETE" ? 204 : 200);
        expect(security(response)).toEqual({ ...DEFAULTS, "access-control-allow-origin": "*" });
      }
    }
  });

  it("does not carry one request's headers into the next", async () => {
    const app = micro()
      .use(cors({ origin: [APP, "https://b.example.com"] }))
      .get("/", () => ({ ok: true }));
    await call(app, "/", from(APP));
    expect(granted(await call(app, "/", from(EVIL)))).toEqual({ vary: "Origin" });
  });
});

describe("an option that is not valid", () => {
  const refused = (make: () => unknown): { code: string; message: string } => {
    try {
      make();
    } catch (error) {
      return error as { code: string; message: string };
    }
    throw new Error("nothing was refused");
  };

  it.each<[string, () => unknown, string]>([
    ["no options", () => (cors as () => unknown)(), 'origin: "https://app.example.com"'],
    ["no origin", () => cors({ maxAge: 5 } as never), 'or "*" for any site'],
    [
      "credentials without named origins",
      () => cors({ origin: "*", credentials: true }),
      "name the origins",
    ],
    ["an origin that is not set", () => cors({ origin: undefined as never }), "Name the origins"],
    ["origin: true", () => cors({ origin: true as never }), "Name the origins"],
    ["no origins", () => cors({ origin: [] }), "Name the origins"],
    ["an empty origin", () => cors({ origin: "" }), "a scheme and a host"],
    ["a path", () => cors({ origin: `${APP}/` }), `Write "${APP}"`],
    ["a default port", () => cors({ origin: `${APP}:443` }), `Write "${APP}"`],
    ["no scheme", () => cors({ origin: "app.example.com" }), "a scheme and a host"],
    ["a pattern", () => cors({ origin: "https://*.example.com" }), "pass a function"],
    ["* in a list", () => cors({ origin: ["*"], credentials: true }), "a scheme and a host"],
    ["the null origin", () => cors({ origin: "null" }), "a scheme and a host"],
    ["Hono's name", () => cors({ allowMethods: ["GET"] } as never), "allowedHeaders"],
    ["methods in a string", () => cors({ origin: "*", methods: "GET,POST" as never }), "an array"],
    [
      "a header injected",
      () => cors({ origin: "*", allowedHeaders: ["X\r\nSet-Cookie: a"] }),
      "an array",
    ],
    [
      "* as a header name with credentials",
      () => cors({ origin: APP, credentials: true, allowedHeaders: ["*"] }),
      'without "*"',
    ],
    ["a max-age in words", () => cors({ origin: "*", maxAge: "10m" as never }), "whole seconds"],
    ["cors not called", () => cors(new Request(APP) as never), "cors({ ... })"],
    ["secureHeaders not called", () => secureHeaders(new Request(APP) as never), "secureHeaders({"],
    [
      "a frame policy",
      () => secureHeaders({ xFrameOptions: "ALLOW" as never }),
      '"SAMEORIGIN", "DENY" or',
    ],
    [
      "a policy that is only true",
      () => secureHeaders({ contentSecurityPolicy: true as never }),
      "{ directives }",
    ],
    ["an empty header", () => secureHeaders({ permissionsPolicy: "" }), "the header"],
    [
      "a max-age that is not seconds",
      () => secureHeaders({ strictTransportSecurity: "max-age=1y" as never }),
      "max-age=",
    ],
    ["helmet's name", () => secureHeaders({ frameguard: false } as never), "xFrameOptions"],
    [
      "a keyword without quotes",
      () => secureHeaders({ contentSecurityPolicy: { directives: { scriptSrc: ["self"] } } }),
      "single quotes",
    ],
    [
      "two directives in one",
      () => secureHeaders({ contentSecurityPolicy: { directives: { scriptSrc: "a.com; b" } } }),
      "single quotes",
    ],
    [
      "directives outside directives",
      () => secureHeaders({ contentSecurityPolicy: { scriptSrc: ["a.com"] } as never }),
      "directives, reportOnly",
    ],
    ["a header split in two", () => secureHeaders({ contentSecurityPolicy: "a\r\nb: c" }), "false"],
  ])("stops the start with EXP4006 and a fix: %s", (_, make, fix) => {
    const error = refused(make);
    expect(error.code).toBe("EXP4006");
    expect(error.message.split("\n  Fix: ")[1]).toContain(fix);
  });
});
