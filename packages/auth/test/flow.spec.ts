/**
 * The whole sign-in, through createApp(), against a fake provider. Runs
 * twice: by Jest on Node, against the source, and by Vitest inside workerd,
 * against the built package (packages/micro/test/workerd).
 */

import { createAuth, github, google, oidc, type AuthOptions, type Profile } from "@expressots/auth";
import {
  AppError,
  EventEmitter,
  createApp,
  createModule,
  defineController,
  provideSingleton,
  requireAuth,
  type App,
  type Class,
  type CreateAppOptions,
} from "@expressots/core/next";
import {
  ACCESS_TOKEN,
  Browser,
  CLIENT_ID,
  CLIENT_SECRET,
  FakeProvider,
  SETUP_TIME_LIMIT,
  base64Url,
  makeKey,
  signJwt,
  type SigningKey,
} from "./fake-provider";

const ORIGIN = "https://app.test";
const SECRET = "0123456789abcdef0123456789abcdef";
const SESSION = "__Host-expressots-session";
const SIGN_IN = "__Host-expressots-signin-";
/** The sign-in cookies a browser holds. */
const pendingOf = (of: Browser): Array<string> =>
  [...of.cookies.keys()].filter((name) => name.startsWith(SIGN_IN));
const client = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };

const Me = defineController("/me", {
  name: "Me",
  routes: (route) => ({
    me: route.GET("/", { guards: [requireAuth<Profile>()] }, ({ principal }) => ({
      details: principal.details,
      roles: principal.roles,
    })),
  }),
});

/** `@provideSingleton()`, called: Vitest's compiler leaves decorator syntax in, which workerd cannot read. */
const singleton = <T extends Class>(cls: T): T => {
  provideSingleton()(cls);
  return cls;
};

/** A route that fails, for what the application's other errors log. */
const Boom = defineController("/boom", {
  name: "Boom",
  routes: (route) => ({
    boom: route.GET("/", { public: true }, () => {
      throw new Error("boom");
    }),
  }),
});

const callbackOf = (id: string): string => `${ORIGIN}/api/auth/${id}/callback`;
let provider: FakeProvider;
let googleFake: FakeProvider;
let githubFake: FakeProvider;
let app: App;
let browser: Browser;
let logged: Array<unknown>;

/** The hosts google() and github() call, whole names: any other is unknown here. */
const GOOGLE_HOSTS = new Set([
  "accounts.google.com",
  "oauth2.googleapis.com",
  "www.googleapis.com",
]);
const GITHUB_HOSTS = new Set(["github.com", "api.github.com"]);

/** Every host of the test's internet; no request leaves it. */
async function internet(request: Request): Promise<Response> {
  const { host } = new URL(request.url);
  if (host === "app.test") return app.handler(request);
  if (host === "id.test") return provider.handler(request);
  if (GOOGLE_HOSTS.has(host)) return googleFake.handler(request);
  if (GITHUB_HOSTS.has(host)) return githubFake.handler(request);
  throw new TypeError(`no such host: ${host}`);
}

function appWith<T = Profile>(
  options: Partial<AuthOptions<T>> = {},
  appOptions: CreateAppOptions = {},
): App {
  const auth = createAuth<T>({
    origin: ORIGIN,
    secret: SECRET,
    providers: [
      oidc({ ...client, id: "corp", issuer: "https://id.test" }),
      google(client),
      github(client),
    ],
    ...options,
  });
  return createApp([createModule([Me, Boom], { name: "App" }), auth.module], {
    prefix: "/api",
    authenticate: auth.authenticator,
    guards: [requireAuth()],
    environment: "production",
    ...appOptions,
  });
}

const realFetch = globalThis.fetch;
const realError = console.error;

beforeEach(async () => {
  provider = await new FakeProvider("https://id.test", [callbackOf("corp")]).start();
  googleFake = await new FakeProvider("https://accounts.google.com", [
    callbackOf("google"),
  ]).start();
  githubFake = await new FakeProvider("https://github.com", [callbackOf("github")]).start();
  app = appWith();
  browser = new Browser(ORIGIN, internet);
  logged = [];
  console.error = (...values: Array<unknown>): void => void logged.push(...values);
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    internet(new Request(input as string, init))) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

/** All that was logged: a line of JSON in production, text and an error elsewhere. */
const logText = (): string =>
  logged
    .map((entry) =>
      entry instanceof Error
        ? `${entry.stack} ${String(entry.cause)} ${JSON.stringify(entry)}`
        : String(entry),
    )
    .join("\n");

/** A refusal: a problem document no cache keeps, no session, no secret. */
async function expectRefusal(response: Response, status: number, code: string): Promise<string> {
  const text = await response.text();
  expect([response.status, text]).toEqual([status, expect.stringContaining(code)]);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  expect(response.headers.getSetCookie().join()).not.toContain(`${SESSION}=ey`);
  for (const secret of [CLIENT_SECRET, ACCESS_TOKEN, SECRET]) expect(text).not.toContain(secret);
  return (JSON.parse(text) as { detail: string }).detail;
}

const me = async (): Promise<unknown> => (await browser.request("/api/me")).json();

describe("a sign-in", () => {
  it("goes to the provider and back, and gives the next request a principal", async () => {
    const before = await browser.request("/api/me");
    expect(before.status).toBe(401);
    expect(before.headers.get("www-authenticate")).toBe("Cookie");
    expect(before.headers.get("cache-control")).toBe("no-store");

    const done = await browser.signIn("/api/auth/corp?returnTo=/home?tab=1");
    expect(done.status).toBe(303);
    expect(done.headers.get("location")).toBe(`${ORIGIN}/home?tab=1`);
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect(done.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await me()).toEqual({
      details: {
        id: "corp:user-1",
        provider: "corp",
        subject: "user-1",
        name: "Ada",
        email: "ada@example.com",
        emailVerified: true,
      },
      roles: [],
    });
  });

  it("sets only Secure, HttpOnly, SameSite=Lax, host-only cookies", async () => {
    const started = await browser.request("/api/auth/corp");
    const done = await browser.signIn("/api/auth/corp");
    const cookies = [...started.headers.getSetCookie(), ...done.headers.getSetCookie()];
    expect(cookies).toHaveLength(3);
    for (const cookie of cookies)
      expect(cookie).toMatch(
        /^__Host-[\w-]+=[^;]*; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/,
      );
    expect(cookies[0]).toContain("Max-Age=600;");
  });

  it("works with Google: an ID token, checked with Google's issuer", async () => {
    await browser.signIn("/api/auth/google");
    expect(await me()).toMatchObject({
      details: { id: "google:user-1", email: "ada@example.com" },
    });
    expect(googleFake.last("/token").form.get("client_secret")).toBe(CLIENT_SECRET);
  });

  it("works with GitHub: its numeric id, and the primary email with whether it is verified", async () => {
    await browser.signIn("/api/auth/github");
    expect(await me()).toMatchObject({
      details: {
        id: "github:583231",
        subject: "583231",
        name: "Mona",
        email: "mona@example.com",
        emailVerified: true,
      },
    });
    githubFake.emails = [{ email: "ceo@example.com", primary: true, verified: false }];
    await browser.signIn("/api/auth/github");
    expect(await me()).toMatchObject({ details: { emailVerified: false } });
  });

  it.each([
    ["the login where the profile has no name", { login: "octocat", name: null }, "octocat"],
    ["none where GitHub sends neither", {}, undefined],
    [
      "none where it sends something else than a text",
      { login: 7, name: { first: "Mona" } },
      undefined,
    ],
  ])("takes from GitHub as the name: %s", async (_, account, name) => {
    githubFake.account = { id: 583231, ...account };
    await browser.signIn("/api/auth/github");
    const { details } = (await me()) as { details: Profile };
    expect(details.id).toBe("github:583231");
    expect(details.name).toBe(name);
  });

  it("sends the secret as the discovery document asks", async () => {
    await browser.signIn("/api/auth/corp");
    expect(provider.last("/token").headers.get("authorization")).toMatch(/^Basic /);
    expect(provider.last("/token").form.has("client_secret")).toBe(false);
    provider.discovery = { token_endpoint_auth_methods_supported: ["client_secret_post"] };
    app = appWith();
    await browser.signIn("/api/auth/corp");
    expect(provider.last("/token").headers.get("authorization")).toBeNull();
    expect(provider.last("/token").form.get("client_secret")).toBe(CLIENT_SECRET);
  });

  // A test each, so that a failure names its case, and so that 95 calls to
  // WebCrypto, one after the other, do not share one test's time limit.
  it.each(
    ["\u00a0", "\u2000", "\u3000", "\ufeff"].flatMap((space) => {
      const code = `U+${space.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
      return [
        { where: `${code} before`, around: (name: string): string => `${space}${name}` },
        { where: `${code} after`, around: (name: string): string => `${name}${space}` },
      ];
    }),
  )("reads its cookies by their exact names, beside others with $where", async ({ around }) => {
    /** Set past `Headers`, which takes only U+00A0 of these on every runtime. */
    const send = (url: string, cookie: string): Promise<Response> => {
      const request = new Request(new URL(url, ORIGIN));
      const get = request.headers.get.bind(request.headers);
      request.headers.get = (name) => (name.toLowerCase() === "cookie" ? cookie : get(name));
      return app.handler(request);
    };
    await browser.signIn("/api/auth/corp");
    const session = browser.cookies.get(SESSION)!;
    const other = around(SESSION);
    for (const [cookie, status] of [
      [`${other}=x; ${SESSION}=${session}`, 200],
      [`${SESSION}=${session}; ${other}=x`, 200],
      [`${other}=${session}`, 401],
    ] as const)
      expect([cookie, (await send("/api/me", cookie)).status]).toEqual([cookie, status]);

    const callback = await browser.toCallback("/api/auth/corp");
    const [name] = pendingOf(browser);
    const value = browser.cookies.get(name)!;
    browser.cookies.delete(name);
    expect((await send(callback, `${around(name)}=${value}`)).status).toBe(400);
    const cookie = `${around(name)}=x; ${name}=${value}`;
    expect([cookie, (await send(callback, cookie)).status]).toEqual([cookie, 303]);
  });

  it("logs out, from this site only", async () => {
    await browser.signIn("/api/auth/corp");
    const foreign = await browser.request("/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://evil.test" },
    });
    await expectRefusal(foreign, 403, "EXP2007");
    expect((await browser.request("/api/me")).status).toBe(200);
    const done = await browser.request("/api/auth/logout", {
      method: "POST",
      headers: { origin: ORIGIN },
    });
    expect(done.status).toBe(204);
    expect((await browser.request("/api/me")).status).toBe(401);
    const back = await browser.request("/api/auth/logout?returnTo=/bye", { method: "POST" });
    expect(back.headers.get("location")).toBe(`${ORIGIN}/bye`);
  });

  it("lists its routes in describe(), a route for each provider", () => {
    const { routes, authenticator } = app.describe();
    expect(authenticator).toBe("SessionAuthenticator");
    expect(
      routes
        .filter((route) => route.controller === "AuthController")
        .map((route) => `${route.method} ${route.path} ${route.public}`),
    ).toEqual([
      "POST /api/auth/logout true",
      "GET /api/auth/corp true",
      "GET /api/auth/corp/callback true",
      "GET /api/auth/google true",
      "GET /api/auth/google/callback true",
      "GET /api/auth/github true",
      "GET /api/auth/github/callback true",
    ]);
  });
});

describe("1. state is bound to the browser and the provider", () => {
  it("refuses login CSRF: an attacker's callback URL in the victim's browser", async () => {
    const attacker = new Browser(ORIGIN, internet);
    const url = await attacker.toCallback("/api/auth/corp");
    await expectRefusal(await browser.request(url), 400, "EXP2007");
    // Also while the victim has a sign-in of their own open.
    await browser.request("/api/auth/corp");
    await expectRefusal(await browser.request(url), 400, "EXP2007");
    expect((await browser.request("/api/me")).status).toBe(401);
    expect(provider.count("/token")).toBe(0);
  });

  it("compares the whole state, not only the part that names the cookie", async () => {
    const url = new URL(await browser.toCallback("/api/auth/corp"));
    const state = url.searchParams.get("state")!;
    url.searchParams.set("state", `${state.slice(0, 12)}${"x".repeat(state.length - 12)}`);
    await expectRefusal(await browser.request(url.href), 400, "EXP2007");
    expect(provider.count("/token")).toBe(0);
  });

  it("refuses the state of another provider's sign-in", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    await expectRefusal(await browser.request(url.replace("/corp/", "/google/")), 400, "EXP2007");
    expect(googleFake.count("/token")).toBe(0);
  });

  it("spends the state: a callback works once, and a failed one spends it too", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    expect((await browser.request(url)).status).toBe(303);
    expect(pendingOf(browser)).toEqual([]);
    await expectRefusal(await browser.request(url), 400, "EXP2007");

    const second = await browser.toCallback("/api/auth/corp");
    await expectRefusal(await browser.request(`${second}&error=x`), 400, "EXP2007");
    expect(pendingOf(browser)).toEqual([]);
    await expectRefusal(await browser.request(second), 400, "EXP2007");
  });

  it("refuses an expired sign-in, and an expired session", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 601_000;
      await expectRefusal(await browser.request(url), 400, "EXP2007");
      Date.now = realNow;
      await browser.signIn("/api/auth/corp");
      expect((await browser.request("/api/me")).status).toBe(200);
      Date.now = () => realNow() + (8 * 60 * 60 + 1) * 1000;
      expect((await browser.request("/api/me")).status).toBe(401);
    } finally {
      Date.now = realNow;
    }
  });

  it("refuses a cookie that was altered, signed with another key, or made for another purpose", async () => {
    await browser.signIn("/api/auth/corp");
    const session = browser.cookies.get(SESSION)!;
    const [payload, signature] = session.split(".");
    const forged = base64Url(
      JSON.stringify({ details: { id: "corp:admin" }, roles: ["admin"], exp: 9999999999 }),
    );
    const pending = new Browser(ORIGIN, internet);
    await pending.request("/api/auth/corp");
    for (const bad of [
      `${forged}.${signature}`,
      `${forged}.`,
      forged,
      `${payload}.${"A".repeat(43)}`,
      pending.cookies.get(pendingOf(pending)[0])!,
      "",
      ".",
      "%%%.%%%",
    ]) {
      browser.cookies.set(SESSION, bad);
      expect([bad, (await browser.request("/api/me")).status]).toEqual([bad, 401]);
    }
    app = appWith({ secret: "another-secret-another-secret-32b" });
    browser.cookies.set(SESSION, session);
    expect((await browser.request("/api/me")).status).toBe(401);
  });

  it("refuses an answer that names another issuer (RFC 9207)", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    await expectRefusal(await browser.request(`${url}&iss=https://evil.test`), 400, "EXP2007");
    const good = await browser.toCallback("/api/auth/corp");
    expect((await browser.request(`${good}&iss=https://id.test`)).status).toBe(303);
  });

  it("answers a cancelled sign-in without repeating what the URL says", async () => {
    const url = new URL(await browser.toCallback("/api/auth/corp"));
    url.searchParams.delete("code");
    url.searchParams.set("error", "access_denied");
    url.searchParams.set("error_description", "<b>call 555-1234</b>");
    const detail = await expectRefusal(await browser.request(url.href), 400, "EXP2007");
    expect(detail).not.toContain("555");
  });
});

describe("2. PKCE and nonce", () => {
  it.each(["corp", "google", "github"])("%s gets an S256 challenge, new each time", async (id) => {
    const urls = [
      new URL(await browser.locationOf(`/api/auth/${id}`)),
      new URL(await browser.locationOf(`/api/auth/${id}`)),
    ];
    for (const name of ["code_challenge", "state"]) {
      const [first, second] = urls.map((url) => url.searchParams.get(name)!);
      expect(first).toMatch(/^[\w-]{43}$/);
      expect(first).not.toBe(second);
    }
    expect(urls[0].searchParams.get("code_challenge_method")).toBe("S256");
    expect(urls[0].searchParams.has("nonce")).toBe(id !== "github");
  });

  it("refuses a code from another sign-in, put in this browser's callback", async () => {
    const stolen = new URL(await new Browser(ORIGIN, internet).toCallback("/api/auth/github"));
    const own = new URL(await browser.toCallback("/api/auth/github"));
    own.searchParams.set("code", stolen.searchParams.get("code")!);
    await expectRefusal(await browser.request(own.href), 502, "EXP2008");
  });
});

describe("3. ID tokens", () => {
  const second = (offset: number): number => Math.floor(Date.now() / 1000) + offset;
  const refuse = async (): Promise<string> =>
    expectRefusal(await browser.signIn("/api/auth/corp"), 502, "EXP2008");

  let rsaKey: SigningKey;
  let weakKey: SigningKey;
  beforeAll(async () => {
    rsaKey = await makeKey("rsa", "RS256");
    weakKey = await makeKey("weak", "RS256", 1024);
  }, SETUP_TIME_LIMIT);

  it("accepts RS256 and ES256", async () => {
    for (const key of [rsaKey, await makeKey("ec", "ES256")]) {
      await provider.useKey(key);
      expect((await browser.signIn("/api/auth/corp")).status).toBe(303);
    }
  });

  it.each(["RS256", "ES256"])("refuses an altered %s token", async (alg) => {
    if (alg === "RS256") await provider.useKey(rsaKey);
    provider.idToken = async (claims) => {
      const [head, , signature] = (await signJwt(claims, provider.key)).split(".");
      return `${head}.${base64Url(JSON.stringify({ ...claims, sub: "admin" }))}.${signature}`;
    };
    expect(await refuse()).toContain("signature is not valid");
  });

  it("follows key rotation, and otherwise keeps the keys and the discovery document", async () => {
    await browser.signIn("/api/auth/corp");
    await browser.signIn("/api/auth/corp");
    expect(provider.count("/jwks")).toBe(1);
    expect(provider.count("/.well-known/openid-configuration")).toBe(1);
    await provider.useKey(await makeKey("key-2"));
    expect((await browser.signIn("/api/auth/corp")).status).toBe(303);
    expect(provider.count("/jwks")).toBe(2);
  });

  it("stops trusting a withdrawn key once the kept keys are old", async () => {
    const old = provider.key;
    await browser.signIn("/api/auth/corp");
    await provider.useKey(await makeKey("key-2"));
    provider.idToken = (claims) => signJwt(claims, old);
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 11 * 60_000;
      expect(await refuse()).toContain("publishes no key");
    } finally {
      Date.now = realNow;
    }
  });

  it("refuses a signature by a key the provider does not publish", async () => {
    const other = await makeKey(provider.key.kid);
    provider.idToken = (claims) => signJwt(claims, other);
    expect(await refuse()).toContain("signature is not valid");
  });

  it("refuses a key shorter than 2048 bits", async () => {
    await provider.useKey(weakKey);
    expect(await refuse()).toContain("shorter than 2048 bits");
  });

  it("refuses alg none, and HS256 signed with the public key", async () => {
    await provider.useKey(rsaKey);
    provider.idToken = async (claims) =>
      `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(claims))}.`;
    await refuse();
    provider.idToken = async (claims) =>
      `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(claims))}.AAAA`;
    expect(await refuse()).toContain("not RS256 or ES256");
    provider.idToken = async (claims) => {
      const input = `${base64Url(JSON.stringify({ alg: "HS256", kid: provider.key.kid }))}.${base64Url(JSON.stringify(claims))}`;
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(provider.key.jwk.n),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input));
      return `${input}.${base64Url(signature)}`;
    };
    expect(await refuse()).toContain("not RS256 or ES256");
  });

  it("refuses an unknown critical extension, a key of another use, and a token it cannot place", async () => {
    provider.idToken = (claims) => signJwt(claims, provider.key, { crit: ["b64"], b64: false });
    expect(await refuse()).toContain("extension");
    provider.idToken = undefined;
    provider.published = [{ ...provider.key.jwk, use: "enc" }];
    expect(await refuse()).toContain("no key");
    provider.published = [
      { ...provider.key.jwk, kid: "a" },
      { ...provider.key.jwk, kid: "b" },
    ];
    provider.idToken = (claims) => signJwt(claims, provider.key, { kid: undefined });
    expect(await refuse()).toContain("no key");
  });

  it.each<[string, () => Record<string, unknown>, string]>([
    ["another issuer", () => ({ iss: "https://evil.test" }), "issuer"],
    ["no issuer", () => ({ iss: undefined }), "issuer"],
    ["another audience", () => ({ aud: "client-2" }), "another application"],
    ["no audience", () => ({ aud: undefined }), "another application"],
    ["two audiences and no azp", () => ({ aud: [CLIENT_ID, "x"] }), "another application"],
    ["another azp", () => ({ aud: [CLIENT_ID, "x"], azp: "x" }), "another application"],
    ["an old expiry", () => ({ exp: second(-61) }), "expired"],
    ["no expiry", () => ({ exp: undefined }), "expired"],
    ["a text expiry", () => ({ exp: "9999999999" }), "expired"],
    ["a future issue time", () => ({ iat: second(120) }), "future"],
    ["no issue time", () => ({ iat: undefined }), "future"],
    ["a future start", () => ({ nbf: second(120) }), "future"],
    ["another nonce", () => ({ nonce: "x".repeat(43) }), "nonce"],
    ["no nonce", () => ({ nonce: undefined }), "nonce"],
    ["no subject", () => ({ sub: undefined }), "no user"],
    ["an empty subject", () => ({ sub: "" }), "no user"],
  ])("refuses %s", async (_name, claims, reason) => {
    provider.claims = claims();
    expect(await refuse()).toContain(reason);
  });

  it("allows for a minute between the clocks, and an audience list that names this client", async () => {
    provider.claims = { exp: second(-30), iat: second(30), aud: [CLIENT_ID, "x"], azp: CLIENT_ID };
    expect((await browser.signIn("/api/auth/corp")).status).toBe(303);
  });

  it("refuses an answer with no ID token", async () => {
    provider.answers["/token"] = () => Response.json({ access_token: ACCESS_TOKEN });
    expect(await refuse()).toContain("no ID token");
  });
});

describe("4. discovery", () => {
  it.each<[string, Record<string, unknown>, string]>([
    ["names another issuer", { issuer: "https://evil.test" }, "another issuer"],
    ["differs by a slash", { issuer: "https://id.test/" }, "exactly"],
    ["has a plain http endpoint", { token_endpoint: "http://id.test/token" }, "https endpoint"],
    ["has no keys", { jwks_uri: undefined }, "https endpoint"],
    ["has http keys", { jwks_uri: "http://id.test/jwks" }, "https endpoint"],
    ["has an http sign-in page", { authorization_endpoint: "http://id.test/a" }, "https endpoint"],
  ])("refuses a document that %s", async (_name, discovery, reason) => {
    provider.discovery = discovery;
    const response = await browser.request("/api/auth/corp");
    expect(await expectRefusal(response, 502, "EXP2008")).toContain(reason);
  });
});

describe("5. accounts", () => {
  it("are told apart by provider and subject, whatever the email", async () => {
    await browser.signIn("/api/auth/corp");
    const corp = (await me()) as { details: Profile };
    await browser.signIn("/api/auth/google");
    const other = (await me()) as { details: Profile };
    expect(corp.details.email).toBe(other.details.email);
    expect(corp.details.subject).toBe(other.details.subject);
    expect(corp.details.id).not.toBe(other.details.id);
  });

  it("GitHub's need a numeric id", async () => {
    githubFake.account = { login: "octocat" };
    await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
  });
});

describe("6. secrets", () => {
  const start = async (options: Partial<AuthOptions>): Promise<string> => {
    try {
      await appWith(options).start();
    } catch (error) {
      expect(error).toMatchObject({ code: "EXP1011" });
      return (error as Error).message;
    }
    return "started";
  };

  it("does not start without them, and names each one that is missing", async () => {
    const message = await start({
      origin: undefined,
      secret: undefined,
      providers: [
        google({ clientId: undefined, clientSecret: "" }),
        oidc({ ...client, id: "corp", issuer: undefined }),
      ],
    });
    for (const name of [
      "origin:",
      "secret:",
      "google's clientId",
      "google's clientSecret",
      "corp's issuer",
    ])
      expect(message).toContain(name);
    expect(message).not.toContain(CLIENT_SECRET);
  });

  it("does not start with a setting that is a promise", async () => {
    const later = Promise.resolve(SECRET) as never;
    const message = await start({
      origin: later,
      secret: later,
      errorPath: later,
      providers: [
        google({ clientId: later, clientSecret: later }),
        oidc({ ...client, id: "corp", issuer: later }),
      ],
    });
    for (const name of [
      "origin:",
      "secret:",
      "google's clientId",
      "google's clientSecret",
      "corp's issuer",
    ])
      expect(message).toContain(name);
    expect(await start({ errorPath: later })).toContain("errorPath:");
    expect(() => appWith({ sessionMaxAge: later })).toThrow("sessionMaxAge");
  });

  it("does not start with an onSignIn that is a promise", async () => {
    class Accounts {}
    const onSignIn = Promise.resolve(singleton(Accounts)) as never;
    await expect((async () => appWith({ onSignIn }).start())()).rejects.toThrow();
  });

  it.each(["authorization", "token", "keys"])(
    "does not start with an http %s endpoint",
    async (name) => {
      const endpoints = {
        authorization: "https://x.test/a",
        token: "https://x.test/t",
        keys: "https://x.test/k",
        [name]: "http://x.test/plain",
      };
      expect(await start({ providers: [{ ...google(client), endpoints }] })).toContain(
        "google's endpoints",
      );
    },
  );

  it("does not start with an http issuer", async () => {
    const plain = oidc({ ...client, id: "corp", issuer: "http://id.test" });
    expect(await start({ providers: [plain] })).toContain("corp's issuer");
  });

  it("needs a signing secret of 32 bytes, and does not repeat a short one", async () => {
    const short = "s3cr3t-of-31-bytes-xxxxxxxxxxxx";
    expect(short).toHaveLength(31);
    const message = await start({ secret: short });
    expect(message).toContain("at least 32 random bytes");
    expect(message).not.toContain(short);
    expect(await start({ secret: `${short}x` })).toBe("started");
  });

  it.each([
    ["http://app.test", false],
    ["https://app.test/api", false],
    ["app.test", false],
    ["https://app.test/", true],
    ["http://localhost:3000", true],
  ])("origin %s starts: %s", async (origin, starts) => {
    expect((await start({ origin })) === "started").toBe(starts);
  });
});

describe("7. redirects", () => {
  it.each([
    "client_id",
    "code_challenge",
    "code_challenge_method",
    "nonce",
    "redirect_uri",
    "request",
    "request_uri",
    "response_mode",
    "response_type",
    "scope",
    "state",
  ])("stops at a provider whose params set %s", (name) => {
    expect(() => appWith({ providers: [google({ ...client, params: { [name]: "x" } })] })).toThrow(
      expect.objectContaining({ code: "EXP1011" }),
    );
  });

  it.each([
    ["params", { params: Promise.resolve({ prompt: "select_account" }) }],
    ["params.prompt", { params: { prompt: Promise.resolve("select_account") } }],
    ["scopes", { scopes: Promise.resolve(["openid"]) }],
    ["scopes.1", { scopes: ["openid", Promise.resolve("email")] }],
  ])("stops at a provider whose %s is a promise", (name, options) => {
    expect(() => appWith({ providers: [google({ ...client, ...(options as object) })] })).toThrow(
      expect.objectContaining({
        code: "EXP1011",
        message: expect.stringContaining(`google's ${name} is a promise`),
      }),
    );
  });

  it.each([
    ["a string", "openid email"],
    ["undefined", undefined],
    ["a list with undefined", ["openid", undefined]],
  ])("stops at a provider whose scopes are %s", (_, scopes) => {
    expect(() => appWith({ providers: [google({ ...client, scopes: scopes as never })] })).toThrow(
      expect.objectContaining({
        code: "EXP1011",
        message: expect.stringContaining("google's scopes are not a list of strings"),
      }),
    );
  });

  it.each([
    ["secretIn is neither", { endpoints: { ...github(client).endpoints, secretIn: "header" } }],
    [
      "secretIn is a promise",
      { endpoints: { ...github(client).endpoints, secretIn: Promise.resolve("basic") } },
    ],
    ["user is a promise", { user: Promise.resolve(github(client).user) }],
  ])("stops at a provider whose %s", (_, changed) => {
    expect(() => appWith({ providers: [{ ...github(client), ...(changed as object) }] })).toThrow(
      expect.objectContaining({ code: "EXP1011", message: expect.stringContaining("github") }),
    );
  });

  it("passes other params on, and ignores the caller's", async () => {
    app = appWith({ providers: [google({ ...client, params: { prompt: "select_account" } })] });
    const url = new URL(
      await browser.locationOf("/api/auth/google?redirect_uri=https://evil.test&state=x"),
    );
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.getAll("redirect_uri")).toEqual([callbackOf("google")]);
    expect(url.searchParams.get("state")).toHaveLength(43);
  });

  it("overrides what a discovery document puts in the authorize URL", async () => {
    provider.discovery = {
      authorization_endpoint:
        "https://id.test/authorize?redirect_uri=https://evil.test&state=x&p=1",
    };
    const url = new URL(await browser.locationOf("/api/auth/corp"));
    expect(url.searchParams.getAll("redirect_uri")).toEqual([callbackOf("corp")]);
    expect(url.searchParams.getAll("state")).toHaveLength(1);
    expect(url.searchParams.get("p")).toBe("1");
  });

  it("takes the callback's host from origin, never from the request", async () => {
    const response = await app.handler(new Request("https://evil.test/api/auth/corp"));
    const url = new URL(response.headers.get("location")!);
    expect(url.searchParams.get("redirect_uri")).toBe(callbackOf("corp"));
  });

  it.each([
    "https://evil.test/",
    "//evil.test",
    "/\\evil.test",
    "\\\\evil.test",
    "/\t/evil.test",
    "javascript:alert(1)",
    "home",
    `/${"a".repeat(3000)}`,
  ])("refuses to return to %j", async (path) => {
    const query = `returnTo=${encodeURIComponent(path)}`;
    await expectRefusal(await browser.request(`/api/auth/corp?${query}`), 400, "EXP2007");
    const logout = await browser.request(`/api/auth/logout?${query}`, { method: "POST" });
    await expectRefusal(logout, 400, "EXP2007");
  });

  it("returns to this origin even for a path that reads as another site", async () => {
    const done = await browser.signIn(
      `/api/auth/corp?returnTo=${encodeURIComponent("/.//evil.test")}`,
    );
    const location = done.headers.get("location")!;
    expect(new URL(location, ORIGIN).origin).toBe(ORIGIN);
  });

  it("refuses returnTo given twice", async () => {
    const response = await browser.request("/api/auth/corp?returnTo=/a&returnTo=//evil.test");
    await expectRefusal(response, 400, "EXP2007");
  });

  it("sends failures to errorPath, with the code alone", async () => {
    app = appWith({ errorPath: "/login" });
    const response = await browser.request("/api/auth/corp/callback?code=c0de&state=x");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/login?error=EXP2007`);
  });
});

describe("8. what a provider sent is never repeated", () => {
  const leaks = [ACCESS_TOKEN, "body-that-must-never-show", CLIENT_SECRET];
  const answers: Array<[string, () => Response]> = [
    [
      "an error",
      () => Response.json({ error: leaks[1], error_description: leaks[0] }, { status: 400 }),
    ],
    ["an error with status 200", () => Response.json({ error: leaks[1] })],
    ["text", () => new Response(`${leaks[0]} ${leaks[1]}`)],
    ["a list", () => Response.json([leaks[1]])],
    [
      "a redirect",
      () =>
        new Response(leaks[1], { status: 307, headers: { location: "https://evil.test/token" } }),
    ],
    [
      "a broken ID token",
      () => Response.json({ id_token: `${leaks[1]}.x.y`, access_token: leaks[0] }),
    ],
  ];

  it.each(answers)("the token endpoint answers with %s", async (_name, answer) => {
    provider.answers["/token"] = answer;
    const text = JSON.stringify(
      await expectRefusal(await browser.signIn("/api/auth/corp"), 502, "EXP2008"),
    );
    const log = logText();
    expect(log).toContain("Sign-in with corp failed");
    for (const leak of leaks) expect(text + log).not.toContain(leak);
  });

  const processEnv = (globalThis as { process?: { env: Record<string, string | undefined> } })
    .process?.env;

  /** Run with this NODE_ENV. A Worker without `process` has none to set. */
  async function withNodeEnv<R>(value: string | undefined, run: () => Promise<R>): Promise<R> {
    if (!processEnv) return run();
    const before = processEnv.NODE_ENV;
    const set = (to: string | undefined): void => {
      if (to === undefined) delete processEnv.NODE_ENV;
      else processEnv.NODE_ENV = to;
    };
    set(value);
    try {
      return await run();
    } finally {
      set(before);
    }
  }

  /** Fail a sign-in in production, which `createApp()` alone says. */
  async function loggedInProduction(url: string): Promise<{ status: number; line: string }> {
    const { status } = await withNodeEnv(undefined, () => browser.request(url));
    expect(logged).toEqual([expect.stringMatching(/^\{.*\}$/)]);
    return { status, line: logged[0] as string };
  }

  /** All that is secret in one sign-in: its query, its cookies, and the client's own. */
  function secretsOf(url: string): Array<string> {
    const { search, searchParams } = new URL(url);
    const cookies = pendingOf(browser).map((name) => browser.cookies.get(name)!);
    expect(cookies).toHaveLength(1);
    const { nonce, verifier } = JSON.parse(
      atob(cookies[0].split(".")[0].replace(/-/g, "+").replace(/_/g, "/")),
    ) as Record<string, string>;
    const values = [searchParams.get("code")!, searchParams.get("state")!, nonce, verifier];
    expect(values.every((value) => value.length > 3)).toBe(true);
    return [...values, ...cookies, search, SECRET, ...leaks];
  }

  it("logs one line of JSON in production, with nothing of the sign-in in it", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    const secrets = secretsOf(url);
    provider.answers["/token"] = () =>
      Response.json({ error: leaks[1], access_token: leaks[0] }, { status: 400 });
    const { status, line } = await loggedInProduction(url);
    expect(status).toBe(502);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      message: "A sign-in failed",
      error: { message: expect.stringContaining("Sign-in with corp failed") },
    });
    for (const secret of secrets) expect(line).not.toContain(secret);
  });

  const JSON_LINE = [expect.stringMatching(/^\{.*\}$/)];
  const TEXT = [expect.stringMatching(/^\[expressots\] /), expect.any(Error)];
  const formats: Array<[string | undefined, string | undefined, Array<unknown>]> = [
    ["production", undefined, JSON_LINE],
    ["production", "development", JSON_LINE],
    ["development", "production", TEXT],
    ["development", undefined, TEXT],
    [undefined, "production", JSON_LINE],
    [undefined, "development", processEnv ? TEXT : JSON_LINE],
    [undefined, undefined, JSON_LINE],
  ];

  it.each(formats)(
    "logs as the application's other errors: environment %s, NODE_ENV %s",
    async (environment, nodeEnv, format) => {
      app = appWith({}, { environment });
      const url = await browser.toCallback("/api/auth/corp");
      const secrets = secretsOf(url);
      provider.answers["/token"] = () =>
        Response.json({ error: leaks[1], access_token: leaks[0] }, { status: 400 });
      const [failed, other] = await withNodeEnv(nodeEnv, async () => {
        expect((await browser.request(url)).status).toBe(502);
        const signIn = logged.splice(0);
        expect((await browser.request("/api/boom")).status).toBe(500);
        return [signIn, logged.splice(0)];
      });
      expect(other).toEqual(format);
      expect(failed).toEqual(format);
      logged = failed;
      expect(logText()).toContain("A sign-in failed");
      for (const secret of secrets) expect(logText()).not.toContain(secret);
    },
  );

  it("logs in the application's format when EventEmitter is replaced", async () => {
    const replaced = [
      { provide: EventEmitter, useValue: { emit: () => Promise.resolve() } as never },
      { provide: EventEmitter, useFactory: () => new EventEmitter(), scope: "request" as const },
    ];
    for (const override of replaced) {
      logged = [];
      app = appWith({}, { overrides: [override] });
      const url = await browser.toCallback("/api/auth/corp");
      provider.answers["/token"] = () => Response.json({}, { status: 400 });
      expect((await loggedInProduction(url)).status).toBe(502);
    }
  });

  it("keeps two applications of one createAuth() apart", async () => {
    const auth = createAuth({
      origin: ORIGIN,
      secret: SECRET,
      providers: [oidc({ ...client, id: "corp", issuer: "https://id.test" })],
    });
    const appIn = (environment: string): App =>
      createApp([auth.module], { prefix: "/api", environment });
    const [production, development] = [appIn("production"), appIn("development")];
    provider.answers["/token"] = () => Response.json({}, { status: 400 });
    for (const [each, format] of [
      [production, JSON_LINE],
      [development, TEXT],
      [production, JSON_LINE],
    ] as const) {
      app = each;
      logged = [];
      await browser.request(await browser.toCallback("/api/auth/corp"));
      expect(logged).toEqual(format);
    }
  });

  it("logs what onSignIn throws whole, with its cause", async () => {
    class Accounts {
      handle(): never {
        throw new Error("No users", { cause: new Error("connect ECONNREFUSED") });
      }
    }
    app = appWith({ onSignIn: singleton(Accounts) });
    const url = await browser.toCallback("/api/auth/corp");
    const secrets = secretsOf(url);
    const { status, line } = await loggedInProduction(url);
    expect(status).toBe(500);
    expect(JSON.parse(line).error).toMatchObject({
      name: "Error",
      message: "No users",
      stack: expect.stringContaining("No users"),
      cause: { message: "connect ECONNREFUSED" },
    });
    for (const secret of secrets) expect(line).not.toContain(secret);
  });

  it("GitHub's API fails or changes", async () => {
    githubFake.answers["/user"] = () => Response.json({ message: leaks[1] }, { status: 401 });
    const failed = await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
    expect(failed).not.toContain(leaks[1]);
    githubFake.answers = { "/user/emails": () => Response.json({ [leaks[1]]: 1 }) };
    const changed = await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
    expect(changed).toContain("a form this provider does not read");
  });

  it("names the fix for a wrong client secret, and for a provider that is down", async () => {
    app = appWith({
      providers: [
        oidc({ clientId: CLIENT_ID, clientSecret: "wrong", id: "corp", issuer: "https://id.test" }),
      ],
    });
    const wrong = await expectRefusal(await browser.signIn("/api/auth/corp"), 502, "EXP2008");
    expect(wrong).toContain("Check the client id and the client secret.");
    app = appWith({ providers: [oidc({ ...client, id: "corp", issuer: "https://down.test" })] });
    const down = await expectRefusal(await browser.request("/api/auth/corp"), 502, "EXP2008");
    expect(down).toContain("did not answer");
  });
});

/** A session cookie made as the package makes one, to give it what the package would not sign. */
async function forge(value: object, secret = SECRET, origin = ORIGIN): Promise<string> {
  const payload = base64Url(JSON.stringify({ exp: 9999999999, roles: [], ...value }));
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes(secret), algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, bytes(`${origin} session ${payload}`));
  return `${payload}.${base64Url(signature)}`;
}

describe("cookies between deployments, secrets and tabs", () => {
  it("M1: refuses both cookies of another origin that shares the secret", async () => {
    const staging = appWith({ origin: "https://staging.test" });
    // The staging application behind this browser's address: only its origin differs.
    const production = app;
    app = staging;
    const started = await browser.request("/api/auth/corp");
    const state = new URL(started.headers.get("location")!).searchParams.get("state");
    browser.cookies.set(
      SESSION,
      await forge({ details: { id: "x" } }, SECRET, "https://staging.test"),
    );
    expect((await browser.request("/api/me")).status).toBe(200);

    app = production;
    expect((await browser.request("/api/me")).status).toBe(401);
    const answer = await browser.request(`/api/auth/corp/callback?code=c&state=${state}`);
    expect(await expectRefusal(answer, 400, "EXP2007")).toContain("did not start in this browser");
  });

  it("L4: signs with the first secret and still reads cookies of the others", async () => {
    const old = "old-secret-old-secret-old-secret";
    await browser.signIn("/api/auth/corp");
    app = appWith({ secret: [old, SECRET] });
    expect((await browser.request("/api/me")).status).toBe(200);
    await browser.signIn("/api/auth/corp");
    app = appWith({ secret: SECRET });
    expect((await browser.request("/api/me")).status).toBe(401);
    app = appWith({ secret: old });
    expect((await browser.request("/api/me")).status).toBe(200);
    for (const secret of [[], [SECRET, "short"], [SECRET, undefined]])
      await expect(appWith({ secret }).start()).rejects.toMatchObject({ code: "EXP1011" });
  });

  it("does not read a cookie longer than a browser keeps, even one well signed", async () => {
    browser.cookies.set(SESSION, await forge({ details: { id: "x" } }));
    expect((await browser.request("/api/me")).status).toBe(200);
    browser.cookies.set(SESSION, await forge({ details: { id: "x".repeat(4000) } }));
    expect((await browser.request("/api/me")).status).toBe(401);
  });

  it("I3: finishes two tabs' sign-ins, in any order", async () => {
    const first = await browser.toCallback("/api/auth/corp?returnTo=/first");
    const second = await browser.toCallback("/api/auth/corp?returnTo=/second");
    expect((await browser.request(second)).headers.get("location")).toBe(`${ORIGIN}/second`);
    expect((await browser.request(first)).headers.get("location")).toBe(`${ORIGIN}/first`);
    expect(pendingOf(browser)).toEqual([]);
  });

  it("I3: drops the oldest sign-ins before they fill the request's headers", async () => {
    const returnTo = `/${"a".repeat(1500)}`;
    let last = "";
    for (let i = 0; i < 12; i++)
      last = await browser.toCallback(`/api/auth/corp?returnTo=${returnTo}`);
    const size = [...browser.cookies].join("; ").length;
    expect(size).toBeLessThan(10_000);
    expect(pendingOf(browser).length).toBeGreaterThan(1);
    expect((await browser.request(last)).status).toBe(303);
  });

  it("L6: answers 400 for a returnTo whose cookie a browser would drop", async () => {
    const path = encodeURIComponent(`/?${"\\".repeat(2000)}`);
    const response = await browser.request(`/api/auth/corp?returnTo=${path}`);
    expect(await expectRefusal(response, 400, "EXP2007")).toContain("too long");
  });
});

describe("provider answers", () => {
  it.each(["/token", "/.well-known/openid-configuration", "/jwks"])(
    "M2: stops reading %s at 1 MiB, whatever length it declares",
    async (path) => {
      let sent = 0;
      let cancelled = false;
      provider.answers[path] = () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              // Ends at 20 MiB, so that reading it all fails the test and not the machine.
              if (++sent > 320) controller.close();
              else controller.enqueue(new Uint8Array(65_536).fill(32));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { headers: { "content-type": "application/json" } },
        );
      const response =
        path === "/.well-known/openid-configuration"
          ? await browser.request("/api/auth/corp")
          : await browser.signIn("/api/auth/corp");
      expect(await expectRefusal(response, 502, "EXP2008")).toContain("more than 1 MiB");
      expect(sent).toBeLessThan(25);
      expect(cancelled).toBe(true);
    },
  );

  it("gives up on a provider that does not answer", async () => {
    const realTimeout = AbortSignal.timeout;
    const asked: Array<number> = [];
    const answered = globalThis.fetch;
    try {
      AbortSignal.timeout = (ms) => {
        asked.push(ms);
        return realTimeout.call(AbortSignal, 20);
      };
      globalThis.fetch = ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        })) as typeof fetch;
      const response = await browser.request("/api/auth/corp");
      expect(await expectRefusal(response, 502, "EXP2008")).toContain("did not answer");
      expect(asked).toEqual([10_000]);
    } finally {
      AbortSignal.timeout = realTimeout;
      globalThis.fetch = answered;
    }
  });

  it("refuses a good body with an error status", async () => {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: "https://id.test", aud: CLIENT_ID, sub: "u", iat: now, exp: now + 60 };
    const start = await browser.locationOf("/api/auth/corp");
    const nonce = new URL(start).searchParams.get("nonce");
    const id_token = await signJwt({ ...claims, nonce }, provider.key);
    const url = await browser.locationOf(start);
    provider.answers["/token"] = () => Response.json({ id_token }, { status: 500 });
    expect(await expectRefusal(await browser.request(url), 502, "EXP2008")).toContain("HTTP 500");
  });

  it("L1: never logs an access token, whatever is in it", async () => {
    const bad = `${ACCESS_TOKEN}\u2028\n`;
    githubFake.answers["/login/oauth/access_token"] = () => Response.json({ access_token: bad });
    const detail = await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
    expect(detail).toContain("visible ASCII");
    expect(githubFake.count("/user")).toBe(0);

    // A network error may quote a header too: its name and code are all that is logged.
    delete githubFake.answers["/login/oauth/access_token"];
    githubFake.answers["/user"] = () => {
      const cause = Object.assign(new Error(ACCESS_TOKEN), { code: "ECONNRESET" });
      throw new TypeError(`Bearer ${ACCESS_TOKEN}`, { cause });
    };
    await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
    expect(logText()).toContain("TypeError ECONNRESET");
    expect(logText()).not.toContain(ACCESS_TOKEN);
  });

  it("L2: does not send the token over http, for a provider of the application's own", async () => {
    const plain = {
      ...github(client),
      user: async (get: (url: string) => Promise<unknown>): Promise<never> =>
        (await get("http://api.github.com/user")) as never,
    };
    app = appWith({ providers: [plain] });
    const detail = await expectRefusal(await browser.signIn("/api/auth/github"), 502, "EXP2008");
    expect(detail).toContain("not https");
    expect(githubFake.count("/user")).toBe(0);
  });

  it.each(["subject", "name", "email", "emailVerified", "claims"])(
    "refuses a user() that gives a promise as %s, and says to await it",
    async (field) => {
      const own = {
        ...github(client),
        user: async () =>
          ({
            subject: "1",
            emailVerified: false,
            claims: {},
            [field]: Promise.resolve(false),
          }) as never,
      };
      app = appWith({ providers: [own] });
      await expectRefusal(await browser.signIn("/api/auth/github"), 500, "EXP2002");
      expect([...browser.cookies.keys()]).toEqual([]);
      expect(logText()).toContain("EXP4016");
      expect(logText()).toContain(`\`await\` what goes into ${field}`);
    },
  );

  it("L3: does not ask a failing issuer again for five seconds, and then does", async () => {
    const path = "/.well-known/openid-configuration";
    const realNow = Date.now;
    provider.answers[path] = () => new Response("", { status: 503 });
    try {
      for (let i = 0; i < 3; i++)
        await expectRefusal(await browser.request("/api/auth/corp"), 502, "EXP2008");
      expect(provider.count(path)).toBe(1);
      provider.answers = {};
      Date.now = () => realNow() + 6_000;
      expect((await browser.signIn("/api/auth/corp")).status).toBe(303);
    } finally {
      Date.now = realNow;
    }
  });

  it("reads the discovery document again after ten minutes", async () => {
    const realNow = Date.now;
    await browser.signIn("/api/auth/corp");
    try {
      Date.now = () => realNow() + 11 * 60_000;
      await browser.request("/api/auth/corp");
    } finally {
      Date.now = realNow;
    }
    expect(provider.count("/.well-known/openid-configuration")).toBe(2);
  });

  it.each<[string, () => Record<string, unknown>]>([
    ["type", () => ({ kty: "RSA", n: "x", e: "AQAB" })],
    ["algorithm", () => ({ ...provider.key.jwk, alg: "ES384" })],
  ])("picks the key by its %s when two share an id", async (_name, other) => {
    provider.published = [
      { ...other(), kid: provider.key.kid },
      provider.key.jwk as unknown as Record<string, unknown>,
    ];
    expect((await browser.signIn("/api/auth/corp")).status).toBe(303);
  });

  it.each<[unknown, boolean]>([
    [true, true],
    ["true", true],
    [false, false],
    ["false", false],
    [undefined, false],
    [1, false],
  ])("email_verified %j is emailVerified: %s", async (claim, verified) => {
    provider.claims = { email_verified: claim };
    await browser.signIn("/api/auth/corp");
    expect(await me()).toMatchObject({
      details: { email: "ada@example.com", emailVerified: verified },
    });
  });
});

describe("answers", () => {
  it("never repeat the callback's code or state", async () => {
    const response = await browser.request("/api/auth/corp/callback?code=c0de-1&state=st4te-1");
    const text = await response.text();
    expect(JSON.parse(text).instance).toBe("/api/auth/corp/callback");
    expect(text).not.toMatch(/c0de-1|st4te-1/);
  });

  it("refuse an error that comes with a code", async () => {
    const url = await browser.toCallback("/api/auth/corp");
    await expectRefusal(await browser.request(`${url}&error=access_denied`), 400, "EXP2007");
    expect(provider.count("/token")).toBe(0);
  });

  it("are never cached: the start and the logout too", async () => {
    const start = await browser.request("/api/auth/corp");
    const logout = await browser.request("/api/auth/logout", { method: "POST" });
    const back = await browser.request("/api/auth/logout?returnTo=/", { method: "POST" });
    expect([start.status, logout.status, back.status]).toEqual([303, 204, 303]);
    for (const response of [start, logout, back])
      expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each<[Record<string, string>, number]>([
    [{ "sec-fetch-site": "cross-site" }, 403],
    [{ "sec-fetch-site": "same-site" }, 403],
    [{ origin: "null" }, 403],
    [{ "sec-fetch-site": "same-origin" }, 204],
    // secureHeaders() sends Referrer-Policy: no-referrer, which makes a page's own form say this.
    [{ "sec-fetch-site": "same-origin", origin: "null" }, 204],
  ])("I5: a logout with %j is answered %d", async (headers, status) => {
    const response = await browser.request("/api/auth/logout", { method: "POST", headers });
    expect(response.status).toBe(status);
  });

  it.each(["//evil.test", "/\t/evil.test", "/\\evil.test", "login"])(
    "L7: does not start with errorPath %j",
    async (errorPath) => {
      await expect(appWith({ errorPath }).start()).rejects.toThrow("errorPath:");
    },
  );

  it("L8: keep the routes of providers corp and corp-callback apart", () => {
    const providers = ["corp", "corp-callback"].map((id) =>
      oidc({ ...client, id, issuer: "https://id.test" }),
    );
    const paths = appWith({ providers })
      .describe()
      .routes.map((route) => route.path);
    for (const path of ["corp", "corp/callback", "corp-callback", "corp-callback/callback"])
      expect(paths).toContain(`/api/auth/${path}`);
  });
});

describe("onSignIn", () => {
  it("turns the profile into the application's user, with roles", async () => {
    class Accounts {
      handle(profile: Profile, { claims }: { claims: Readonly<Record<string, unknown>> }) {
        return { details: { user: profile.id, sub: claims.sub }, roles: ["admin"] };
      }
    }
    app = appWith({ onSignIn: singleton(Accounts) });
    await browser.signIn("/api/auth/corp");
    expect(await me()).toEqual({
      details: { user: "corp:user-1", sub: "user-1" },
      roles: ["admin"],
    });
  });

  it("refuses an account, answers with an AppError's status, and hides any other failure", async () => {
    let result: () => undefined = () => undefined;
    class Accounts {
      handle(): undefined {
        return result();
      }
    }
    app = appWith({ onSignIn: singleton(Accounts) });
    await expectRefusal(await browser.signIn("/api/auth/corp"), 403, "EXP2007");
    result = () => {
      throw new AppError("Ask for an invitation.", 409, { errorCode: "INVITE" });
    };
    await expectRefusal(await browser.signIn("/api/auth/corp"), 409, "INVITE");
    result = () => {
      throw new Error("connect ECONNREFUSED db.internal");
    };
    const hidden = await expectRefusal(await browser.signIn("/api/auth/corp"), 500, "EXP2002");
    expect(hidden).not.toContain("db.internal");
    expect(pendingOf(browser)).toEqual([]);
  });

  it("L5: a 401 names the scheme", async () => {
    class Accounts {
      handle(): never {
        throw new AppError("Sign in with your work account.", 401);
      }
    }
    app = appWith({ onSignIn: singleton(Accounts) });
    const response = await browser.signIn("/api/auth/corp");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Cookie");
  });

  it("I4: a refused account ends the session of the one before; a bad callback does not", async () => {
    let allowed = true;
    class Accounts {
      handle(profile: Profile) {
        return allowed ? { details: profile } : undefined;
      }
    }
    app = appWith({ onSignIn: singleton(Accounts) });
    await browser.signIn("/api/auth/corp");
    await browser.request("/api/auth/corp/callback?code=c&state=s");
    expect((await browser.request("/api/me")).status).toBe(200);
    allowed = false;
    await expectRefusal(await browser.signIn("/api/auth/corp"), 403, "EXP2007");
    expect((await browser.request("/api/me")).status).toBe(401);
  });

  it("may start the application's own session with a Response", async () => {
    class OwnSession {
      handle(): Response {
        const response = Response.redirect(`${ORIGIN}/welcome`, 303);
        const headers = new Headers(response.headers);
        headers.append("set-cookie", "sid=1; Path=/; HttpOnly; Secure; SameSite=Lax");
        return new Response(null, { status: 303, headers });
      }
    }
    app = appWith({ onSignIn: singleton(OwnSession) });
    const done = await browser.signIn("/api/auth/corp");
    expect(done.headers.get("location")).toBe(`${ORIGIN}/welcome`);
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect([...browser.cookies.keys()]).toEqual(["sid"]);
  });

  it("may answer with a Response of the class that was global before a library replaced it", async () => {
    const Native = globalThis.Response;
    class Answers {
      handle(): Response {
        return new Native(null, { status: 303, headers: { location: `${ORIGIN}/welcome` } });
      }
    }
    app = appWith({ onSignIn: singleton(Answers) });
    globalThis.Response = class extends Native {};
    try {
      const done = await browser.signIn("/api/auth/corp");
      expect(done.status).toBe(303);
      expect(done.headers.get("location")).toBe(`${ORIGIN}/welcome`);
      expect([...browser.cookies.keys()]).toEqual([]);
    } finally {
      globalThis.Response = Native;
    }
  });

  it.each([
    ["{}", {}],
    ["roles alone", { roles: ["admin"] }],
    ["an AppError", new AppError("Suspended", 403)],
    ["an AppError with details", new AppError("Suspended", 403, { details: { name: "Ada" } })],
    ["an Error", new Error("Suspended")],
  ])("refuses the sign-in when it gives %s", async (_, result) => {
    class Partial {
      handle() {
        return result as { details: unknown };
      }
    }
    app = appWith({ onSignIn: singleton(Partial) });
    await expectRefusal(await browser.signIn("/api/auth/corp"), 500, "EXP2002");
    expect(logText()).toContain("onSignIn gave an Error or no details.");
    expect(logText()).toContain("Return { details, roles }, or undefined to refuse the sign-in.");
    expect(logText()).toContain("Throw an error, do not return it.");
    expect([...browser.cookies.keys()]).toEqual([]);
  });

  /** A promise of another library: `toJSON` gives JSON something else to write. */
  const thenable = { then: () => undefined, toJSON: () => ({ pending: true }) };
  it.each([
    ["details", "are a promise", { details: Promise.resolve({ name: "Ada" }), roles: ["admin"] }],
    ["details", "are another library's promise", { details: thenable }],
    ["details", "hold a promise", { details: { user: { name: Promise.resolve("Ada") } } }],
    ["roles", "are a promise", { details: { name: "Ada" }, roles: Promise.resolve(["admin"]) }],
    ["roles", "hold a promise", { details: { name: "Ada" }, roles: [Promise.resolve("admin")] }],
  ])("refuses the sign-in when the %s %s, and says to await them", async (field, _, result) => {
    class Unawaited {
      handle() {
        return result as { details: unknown };
      }
    }
    app = appWith({ onSignIn: singleton(Unawaited) });
    await expectRefusal(await browser.signIn("/api/auth/corp"), 500, "EXP2002");
    expect([...browser.cookies.keys()]).toEqual([]);
    expect((await browser.request("/api/me")).status).toBe(401);
    expect(logText()).toContain("EXP4016");
    expect(logText()).toContain(`\`await\` what goes into ${field}`);
  });

  it("gives no role for roles that are no array", async () => {
    class OneRole {
      handle() {
        return { details: { name: "Ada" }, roles: "admin" as unknown as Array<string> };
      }
    }
    app = appWith({ onSignIn: singleton(OneRole) });
    await browser.signIn("/api/auth/corp");
    expect(await me()).toEqual({ details: { name: "Ada" }, roles: [] });
  });

  it("keeps a caller whose details are undefined", async () => {
    class Nameless {
      handle() {
        return { details: undefined, roles: ["admin"] };
      }
    }
    app = appWith({ onSignIn: singleton(Nameless) });
    await browser.signIn("/api/auth/corp");
    expect(await me()).toEqual({ details: null, roles: ["admin"] });
  });

  it("says when the session does not fit in a cookie", async () => {
    class Big {
      handle() {
        return { details: { text: "x".repeat(4000) } };
      }
    }
    app = appWith({ onSignIn: singleton(Big) });
    await expectRefusal(await browser.signIn("/api/auth/corp"), 500, "EXP2002");
    expect(logText()).toContain("Return less in details");
  });
});

describe("createAuth() stops at a mistake in its options", () => {
  const user = async (): Promise<never> => {
    throw new Error("unused");
  };
  const endpoints = { authorization: "https://x.test/a", token: "https://x.test/t" };
  it.each<[string, Partial<AuthOptions>, string]>([
    ["no provider", { providers: [] }, "no providers"],
    ["one id twice", { providers: [google(client), google(client)] }, 'the id "google"'],
    ["an id that is a route", { providers: [{ ...google(client), id: "logout" }] }, "logout"],
    ["an id with a colon", { providers: [{ ...google(client), id: "a:b" }] }, "a:b"],
    [
      "no way to find the user",
      { providers: [{ id: "x", scopes: [], endpoints, ...client }] },
      "who signed in",
    ],
    [
      "an issuer whose keys are missing",
      {
        providers: [{ id: "x", scopes: [], endpoints, issuer: "https://x.test", user, ...client }],
      },
      "who signed in",
    ],
    ["a session with no length", { sessionMaxAge: 0 }, "sessionMaxAge"],
  ])("%s", (_name, options, message) => {
    expect(() => appWith(options)).toThrow(message);
  });
});
