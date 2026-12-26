import { describe, it, expect } from "vitest";
import {
  DEFAULT_AGENT_HOST,
  extractHandshakeToken,
  hostnameOf,
  isLoopbackHost,
  isOriginAllowed,
  isTokenAccepted,
  refusalOf,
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

describe("hostnameOf", () => {
  it.each([
    ["localhost", "localhost"],
    ["localhost:3334", "localhost"],
    ["LocalHost.:3334", "localhost"],
    ["127.0.0.1.", "127.0.0.1"],
    ["[::1]", "[::1]"],
    ["[::1]:3334", "[::1]"],
    ["[0:0:0:0:0:0:0:1]:80", "[::1]"],
    ["my_app.test:", "my_app.test"],
  ])("reads %s", (header, hostname) => {
    expect(hostnameOf(header)).toBe(hostname);
  });

  it.each([
    undefined,
    "",
    ".",
    ":3334",
    "::1",
    "[::1",
    "[localhost]",
    "localhost:port",
    "localhost:99999",
    "localhost:80:80",
    "other.example@localhost",
    "localhost/other.example",
    "localhost?",
    "localhost#",
    "localhost\\",
    "local host",
    "%6cocalhost",
  ])("does not read %j", (header) => {
    expect(hostnameOf(header)).toBeNull();
  });
});

describe("refusalOf", () => {
  const policy = resolveAccessPolicy(
    { allowedOrigins: ["https://Studio.example:8443"] },
    NO_ENV,
  );
  const withToken = { ...policy, token: "s3cret" };
  const host = "localhost:3334";

  it.each(["localhost", "127.8.9.10:1", "[::1]:3334", "studio.example"])(
    "answers to the name %s",
    (name) => {
      expect(refusalOf({ host: name }, policy)).toBeNull();
    },
  );

  it.each([
    "other.example",
    "localhost.other.example",
    "studio.example.other.example",
    "app.studio.example",
    "0.0.0.0:3334",
    "10.0.0.5:3334",
    "localhost, other.example",
  ])("does not answer to the name %s", (name) => {
    expect(refusalOf({ host: name }, policy)).not.toBeNull();
    expect(refusalOf({ host: name }, withToken)).toBeNull();
  });

  it("answers to the configured host", () => {
    const named = { ...policy, host: "Studio-Box" };
    expect(refusalOf({ host: "studio-box:3334" }, named)).toBeNull();
  });

  it("decides by the origin when there is one, with a token too", () => {
    for (const rules of [policy, withToken]) {
      expect(
        refusalOf({ host, origin: "http://localhost:3333" }, rules),
      ).toBeNull();
      expect(
        refusalOf({ host, origin: "https://other.example" }, rules),
      ).toEqual({
        name: "https://other.example",
        text: 'The Studio agent does not answer a page from "https://other.example". If you open Studio at this address, add it to EXPRESSOTS_STUDIO_ALLOWED_ORIGINS.',
      });
    }
  });

  it("answers a request without an origin, unless it is from another site", () => {
    expect(refusalOf({ host }, policy)).toBeNull();
    expect(
      refusalOf({ host, "sec-fetch-site": "same-site" }, policy),
    ).toBeNull();
    expect(
      refusalOf({ host, "sec-fetch-site": "cross-site" }, policy),
    ).not.toBeNull();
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
