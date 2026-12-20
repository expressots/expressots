import { OAuthClient, OAuthError } from "./oauth-client";
import { AuthorizationStateStore } from "./state-store";
import { pkceChallengeS256, randomUrlSafe } from "./pkce";
import { signSessionToken, verifySessionToken, decodeJwtPayload } from "./jwt";

const ID_TOKEN_PAYLOAD = {
  sub: "google-user-1",
  email: "ada@example.com",
  name: "Ada Lovelace",
};

function makeIdToken(payload: Record<string, unknown>): string {
  const enc = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${enc({ alg: "RS256", typ: "JWT" })}.${enc(payload)}.fakesig`;
}

function mockFetch(routes: Record<string, (init?: RequestInit) => object>) {
  return jest.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    for (const [prefix, handler] of Object.entries(routes)) {
      if (url.startsWith(prefix)) {
        return {
          ok: true,
          status: 200,
          json: async () => handler(init),
          text: async () => JSON.stringify(handler(init)),
        } as unknown as Response;
      }
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({}),
      text: async () => "not found",
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("OAuthClient", () => {
  let store: AuthorizationStateStore;

  beforeEach(() => {
    store = new AuthorizationStateStore();
  });

  it("startLogin returns a redirect URL with PKCE params", () => {
    const client = new OAuthClient({
      provider: "google",
      clientId: "cid",
      clientSecret: "secret",
      redirectUri: "http://localhost:3000/api/auth/google/callback",
      stateStore: store,
    });
    const { url, state } = client.startLogin();
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(parsed.searchParams.get("client_id")).toBe("cid");
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("state")).toBe(state);
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("code_challenge")).toBeTruthy();
    expect(parsed.searchParams.get("scope")).toBe("openid email profile");
  });

  it("completes the full authorization-code flow with a shared store across instances", async () => {
    const fetchImpl = mockFetch({
      "https://oauth2.googleapis.com/token": () => ({
        access_token: "at-1",
        id_token: makeIdToken(ID_TOKEN_PAYLOAD),
      }),
    });
    const baseOptions = {
      provider: "google" as const,
      clientId: "cid",
      clientSecret: "secret",
      redirectUri: "http://localhost:3000/api/auth/google/callback",
      stateStore: store,
    };

    const loginInstance = new OAuthClient(baseOptions);
    const { state, url } = loginInstance.startLogin();
    const verifier = store.consume(state);
    expect(verifier).toBeDefined();
    expect(pkceChallengeS256(verifier!.codeVerifier)).toBe(
      new URL(url).searchParams.get("code_challenge"),
    );
    store.save(verifier!);

    // Simulate the callback handled by a DIFFERENT instance (request scope)
    const callbackInstance = new OAuthClient({ ...baseOptions, fetchImpl });
    const { profile, tokens } = await callbackInstance.handleCallback({
      code: "authcode-1",
      state,
    });

    expect(profile.id).toBe("google-user-1");
    expect(profile.email).toBe("ada@example.com");
    expect(profile.name).toBe("Ada Lovelace");
    expect(profile.provider).toBe("google");
    expect(tokens.access_token).toBe("at-1");

    const tokenCall = (fetchImpl as unknown as jest.Mock).mock.calls.find((c) =>
      String(c[0]).startsWith("https://oauth2.googleapis.com/token"),
    );
    const body = new URLSearchParams(
      (tokenCall![1] as RequestInit).body as string,
    );
    expect(body.get("code_verifier")).toBe(verifier!.codeVerifier);
    expect(body.get("code")).toBe("authcode-1");
    expect(body.get("grant_type")).toBe("authorization_code");
  });

  it("rejects a callback with unknown state", async () => {
    const client = new OAuthClient({
      provider: "github",
      clientId: "cid",
      redirectUri: "http://localhost:3000/cb",
      stateStore: store,
    });
    await expect(
      client.handleCallback({ code: "x", state: "bogus" }),
    ).rejects.toThrow("Invalid or expired state");
  });

  it("state is single-use", async () => {
    const fetchImpl = mockFetch({
      "https://github.com/login/oauth/access_token": () => ({
        access_token: "at-2",
      }),
      "https://api.github.com/user": () => ({
        id: 42,
        email: "gh@example.com",
        login: "octocat",
      }),
    });
    const client = new OAuthClient({
      provider: "github",
      clientId: "cid",
      redirectUri: "http://localhost:3000/cb",
      stateStore: store,
      fetchImpl,
    });
    const { state } = client.startLogin();
    await client.handleCallback({ code: "c", state });
    await expect(client.handleCallback({ code: "c", state })).rejects.toThrow(
      OAuthError,
    );
  });

  it("maps the github profile from the userinfo endpoint", async () => {
    const fetchImpl = mockFetch({
      "https://github.com/login/oauth/access_token": () => ({
        access_token: "at-3",
      }),
      "https://api.github.com/user": () => ({
        id: 7,
        email: null,
        login: "mona",
      }),
    });
    const client = new OAuthClient({
      provider: "github",
      clientId: "cid",
      redirectUri: "http://localhost:3000/cb",
      stateStore: store,
      fetchImpl,
    });
    const { state } = client.startLogin();
    const { profile } = await client.handleCallback({ code: "c", state });
    expect(profile).toMatchObject({
      id: "7",
      name: "mona",
      provider: "github",
    });
  });

  it("propagates token endpoint errors as OAuthError", async () => {
    const failing = jest.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => "invalid_client",
      json: async () => ({}),
    })) as unknown as typeof fetch;
    const client = new OAuthClient({
      provider: "google",
      clientId: "cid",
      redirectUri: "http://localhost:3000/cb",
      stateStore: store,
      fetchImpl: failing,
    });
    const { state } = client.startLogin();
    await expect(client.handleCallback({ code: "c", state })).rejects.toThrow(
      "Token exchange failed",
    );
  });
});

describe("session tokens", () => {
  const secret = "test-secret-at-least-32-chars-long!!";

  it("round-trips a signed token", () => {
    const token = signSessionToken(
      { id: "u1", roles: ["user"] },
      { secret, expiresIn: 60 },
    );
    const claims = verifySessionToken(token, { secret });
    expect(claims).toMatchObject({ id: "u1", roles: ["user"] });
  });

  it("rejects tampered tokens", () => {
    const token = signSessionToken({ id: "u1" }, { secret });
    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.AAAA${parts[2].slice(4)}`;
    expect(verifySessionToken(tampered, { secret })).toBeNull();
  });

  it("rejects wrong issuer", () => {
    const token = signSessionToken({ id: "u1" }, { secret, issuer: "a" });
    expect(verifySessionToken(token, { secret, issuer: "b" })).toBeNull();
  });

  it("rejects expired tokens", () => {
    const token = signSessionToken({ id: "u1" }, { secret, expiresIn: -1 });
    expect(verifySessionToken(token, { secret })).toBeNull();
  });

  it("rejects short secrets", () => {
    expect(() => signSessionToken({}, { secret: "short" })).toThrow();
  });
});

describe("decodeJwtPayload", () => {
  it("decodes without verifying", () => {
    expect(decodeJwtPayload(makeIdToken({ sub: "x" }))).toMatchObject({
      sub: "x",
    });
  });
});

describe("pkce helpers", () => {
  it("generates url-safe random strings", () => {
    const value = randomUrlSafe();
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(value.length).toBeGreaterThanOrEqual(43);
  });
});
