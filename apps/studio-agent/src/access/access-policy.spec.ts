import { describe, it, expect } from "vitest";
import {
  DEFAULT_AGENT_HOST,
  extractHandshakeToken,
  isLoopbackHost,
  isOriginAllowed,
  isRequestAllowed,
  isTokenAccepted,
  resolveAccessPolicy,
} from "./access-policy.js";

const NO_ENV: NodeJS.ProcessEnv = {};

describe("isLoopbackHost", () => {
  it.each([
    "localhost",
    "LOCALHOST",
    "127.0.0.1",
    "127.8.9.10",
    "::1",
    "[::1]",
  ])("treats %s as loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each([
    "0.0.0.0",
    "10.0.0.133",
    "192.168.1.20",
    "evil.example",
    "::",
    "127.0.0.1.evil.example",
  ])("treats %s as reachable from elsewhere", (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});

describe("resolveAccessPolicy", () => {
  it("binds loopback with no token by default", () => {
    expect(resolveAccessPolicy({}, NO_ENV)).toEqual({
      host: DEFAULT_AGENT_HOST,
      token: null,
      tokenGenerated: false,
      allowedOrigins: [],
    });
  });

  it("reads host, token and origins from the environment", () => {
    const policy = resolveAccessPolicy(
      {},
      {
        EXPRESSOTS_STUDIO_HOST: "0.0.0.0",
        EXPRESSOTS_STUDIO_TOKEN: "from-env",
        EXPRESSOTS_STUDIO_ALLOWED_ORIGINS:
          "https://studio.example, not a url ,http://Tools.Example:8080/",
      },
    );
    expect(policy.host).toBe("0.0.0.0");
    expect(policy.token).toBe("from-env");
    expect(policy.tokenGenerated).toBe(false);
    expect(policy.allowedOrigins).toEqual([
      "https://studio.example",
      "http://tools.example:8080",
    ]);
  });

  it("prefers explicit options over the environment", () => {
    const policy = resolveAccessPolicy(
      { host: "127.0.0.1", authToken: "explicit" },
      {
        EXPRESSOTS_STUDIO_HOST: "0.0.0.0",
        EXPRESSOTS_STUDIO_TOKEN: "from-env",
      },
    );
    expect(policy.host).toBe("127.0.0.1");
    expect(policy.token).toBe("explicit");
  });

  it("generates a token when bound beyond loopback without one", () => {
    const first = resolveAccessPolicy({ host: "0.0.0.0" }, NO_ENV);
    const second = resolveAccessPolicy({ host: "0.0.0.0" }, NO_ENV);
    expect(first.tokenGenerated).toBe(true);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(second.token).not.toBe(first.token);
  });

  it("treats a blank token as absent", () => {
    expect(resolveAccessPolicy({ authToken: "   " }, NO_ENV).token).toBeNull();
  });
});

describe("isOriginAllowed", () => {
  const policy = resolveAccessPolicy(
    { allowedOrigins: ["https://studio.example"] },
    NO_ENV,
  );

  it.each([
    "http://localhost:3333",
    "http://127.0.0.1:5173",
    "http://[::1]:3333",
    "https://studio.example",
  ])("allows %s", (origin) => {
    expect(isOriginAllowed(origin, policy)).toBe(true);
  });

  it.each([
    "https://evil.example",
    "http://localhost.evil.example",
    "https://studio.example.evil.example",
    "http://studio.example",
    "null",
    "file://",
    "not a url",
  ])("rejects %s", (origin) => {
    expect(isOriginAllowed(origin, policy)).toBe(false);
  });
});

describe("isRequestAllowed", () => {
  const policy = resolveAccessPolicy({}, NO_ENV);

  it("decides by Origin when one is present", () => {
    expect(isRequestAllowed({ origin: "http://localhost:3333" }, policy)).toBe(
      true,
    );
    expect(isRequestAllowed({ origin: "https://evil.example" }, policy)).toBe(
      false,
    );
  });

  it("lets a client without an Origin through to the token gate", () => {
    expect(isRequestAllowed({}, policy)).toBe(true);
    expect(isRequestAllowed({ "sec-fetch-site": "same-site" }, policy)).toBe(
      true,
    );
  });

  it("rejects a cross-site browser request that omits Origin", () => {
    expect(isRequestAllowed({ "sec-fetch-site": "cross-site" }, policy)).toBe(
      false,
    );
  });
});

describe("token gate", () => {
  it("reads the token from auth, then from the query", () => {
    expect(
      extractHandshakeToken({ auth: { token: "a" }, query: { token: "b" } }),
    ).toBe("a");
    expect(extractHandshakeToken({ auth: {}, query: { token: "b" } })).toBe(
      "b",
    );
    expect(extractHandshakeToken({ query: { token: ["c", "d"] } })).toBe("c");
    expect(
      extractHandshakeToken({ auth: { token: 42 }, query: {} }),
    ).toBeUndefined();
  });

  it("accepts anything when no token is required", () => {
    const open = resolveAccessPolicy({}, NO_ENV);
    expect(isTokenAccepted(undefined, open)).toBe(true);
  });

  it("requires an exact match when a token is set", () => {
    const locked = resolveAccessPolicy({ authToken: "correct horse" }, NO_ENV);
    expect(isTokenAccepted("correct horse", locked)).toBe(true);
    expect(isTokenAccepted("correct hors", locked)).toBe(false);
    expect(isTokenAccepted("", locked)).toBe(false);
    expect(isTokenAccepted(undefined, locked)).toBe(false);
  });
});
