/**
 * A sign-in provider in memory: OpenID Connect (discovery, authorize, token,
 * keys) and GitHub's API. It is strict where a real one is: exact redirect
 * URIs, PKCE, one use per code. On fetch and Web Crypto alone, so the same
 * suite runs on Node and inside workerd.
 */

export const CLIENT_ID = "client-1";
export const CLIENT_SECRET = "client-secret-that-must-never-show";
export const ACCESS_TOKEN = "access-token-that-must-never-show";

type Json = Record<string, unknown>;

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

export function base64Url(value: Uint8Array | ArrayBuffer | string): string {
  const bytes = typeof value === "string" ? bytesOf(value) : new Uint8Array(value as ArrayBuffer);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

const RSA = {
  name: "RSASSA-PKCS1-v1_5",
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: "SHA-256",
};
const EC = { name: "ECDSA", namedCurve: "P-256" };

export interface SigningKey {
  kid: string;
  alg: "RS256" | "ES256";
  privateKey: CryptoKey;
  jwk: JsonWebKey & { kid: string };
}

export async function makeKey(
  kid: string,
  alg: "RS256" | "ES256" = "ES256",
  bits = 2048,
): Promise<SigningKey> {
  const pair = (await crypto.subtle.generateKey(
    alg === "RS256" ? { ...RSA, modulusLength: bits } : EC,
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { kid, alg, privateKey: pair.privateKey, jwk: { ...jwk, kid, use: "sig" } };
}

export async function signJwt(claims: Json, key: SigningKey, header: Json = {}): Promise<string> {
  const head = base64Url(JSON.stringify({ alg: key.alg, kid: key.kid, typ: "JWT", ...header }));
  const input = `${head}.${base64Url(JSON.stringify(claims))}`;
  const algorithm = key.alg === "RS256" ? RSA.name : { name: "ECDSA", hash: "SHA-256" };
  const signature = await crypto.subtle.sign(algorithm, key.privateKey, bytesOf(input));
  return `${input}.${base64Url(signature)}`;
}

interface Grant {
  challenge: string;
  nonce: string | null;
  redirectUri: string;
}

/**
 * For a `beforeAll`, in ms. Making an RSA key is a search for primes, so its
 * time varies: up to 0.5 s on an idle machine with Node 20, and past a test's
 * own 5 s on a busy one. 60 s is about 100 times the idle worst case, and
 * still ends a hook that hangs. Make RSA keys there, never inside a test.
 */
export const SETUP_TIME_LIMIT = 60_000;

export class FakeProvider {
  key!: SigningKey;
  published: Array<Json> = [];
  /** What a test changes. */
  claims: Json = {};
  discovery: Json = {};
  /** Replaces the ID token. */
  idToken: ((claims: Json) => Promise<string>) | undefined;
  /** Replaces an endpoint's answer, by path. */
  answers: Record<string, () => Response> = {};
  account: Json = { id: 583231, login: "octocat", name: "Mona" };
  emails: Array<Json> = [
    { email: "old@example.com", primary: false, verified: true },
    { email: "mona@example.com", primary: true, verified: true },
  ];
  /** Every request, for a test to look back at. */
  readonly seen: Array<{ path: string; url: URL; form: URLSearchParams; headers: Headers }> = [];
  private readonly grants = new Map<string, Grant>();

  constructor(
    readonly issuer: string,
    readonly redirectUris: Array<string>,
  ) {}

  async start(): Promise<this> {
    await this.useKey(await makeKey("key-1"));
    return this;
  }

  /** Rotate: publish and sign with this key alone. */
  async useKey(key: SigningKey): Promise<void> {
    this.key = key;
    this.published = [key.jwk as unknown as Json];
  }

  count(path: string): number {
    return this.seen.filter((entry) => entry.path === path).length;
  }

  last(path: string): { url: URL; form: URLSearchParams; headers: Headers } {
    return this.seen.filter((entry) => entry.path === path).pop()!;
  }

  readonly handler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname;
    const form = new URLSearchParams(
      request.method === "POST" ? new TextDecoder().decode(await request.arrayBuffer()) : "",
    );
    this.seen.push({ path, url, form, headers: request.headers });
    if (this.answers[path]) return this.answers[path]();

    if (path.endsWith("/.well-known/openid-configuration"))
      return Response.json({
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/authorize`,
        token_endpoint: `${this.issuer}/token`,
        jwks_uri: `${this.issuer}/jwks`,
        ...this.discovery,
      });
    if (/\/(jwks|certs)$/.test(path)) return Response.json({ keys: this.published });
    if (/\/(authorize|auth)$/.test(path)) return this.authorize(url);
    if (/\/(token|access_token)$/.test(path)) return this.exchange(form, request.headers);
    if (path === "/user" || path === "/user/emails") {
      if (request.headers.get("authorization") !== `Bearer ${ACCESS_TOKEN}`)
        return Response.json({ message: "Bad credentials" }, { status: 401 });
      return Response.json(path === "/user" ? this.account : this.emails);
    }
    return new Response("not found", { status: 404 });
  };

  /** The user agrees at once. */
  private authorize(url: URL): Response {
    const query = url.searchParams;
    const redirectUri = query.get("redirect_uri") ?? "";
    if (
      query.getAll("redirect_uri").length !== 1 ||
      !this.redirectUris.includes(redirectUri) ||
      query.get("client_id") !== CLIENT_ID ||
      query.get("response_type") !== "code" ||
      query.get("code_challenge_method") !== "S256"
    )
      return new Response(`bad authorize request ${url.search}`, { status: 400 });
    const code = base64Url(crypto.getRandomValues(new Uint8Array(16)));
    this.grants.set(code, {
      challenge: query.get("code_challenge") ?? "",
      nonce: query.get("nonce"),
      redirectUri,
    });
    const back = new URL(redirectUri);
    back.searchParams.set("code", code);
    back.searchParams.set("state", query.get("state") ?? "");
    return new Response(null, { status: 302, headers: { location: back.href } });
  }

  private async exchange(form: URLSearchParams, headers: Headers): Promise<Response> {
    const basic = `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`;
    if (headers.get("authorization") !== basic && form.get("client_secret") !== CLIENT_SECRET)
      return Response.json({ error: "invalid_client" }, { status: 401 });
    const code = form.get("code") ?? "";
    const grant = this.grants.get(code);
    this.grants.delete(code);
    const digest = await crypto.subtle.digest("SHA-256", bytesOf(form.get("code_verifier") ?? ""));
    if (
      !grant ||
      grant.redirectUri !== form.get("redirect_uri") ||
      grant.challenge !== base64Url(digest)
    )
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    const now = Math.floor(Date.now() / 1000);
    const claims: Json = {
      iss: this.issuer,
      aud: CLIENT_ID,
      sub: "user-1",
      iat: now,
      exp: now + 300,
      nonce: grant.nonce,
      name: "Ada",
      email: "ada@example.com",
      email_verified: true,
      ...this.claims,
    };
    return Response.json({
      access_token: ACCESS_TOKEN,
      token_type: "Bearer",
      id_token: this.idToken ? await this.idToken(claims) : await signJwt(claims, this.key),
    });
  }
}

/** A browser, as far as a sign-in needs one: it keeps cookies and follows redirects. */
export class Browser {
  readonly cookies = new Map<string, string>();

  /** `send` answers any URL; `origin` is the site whose cookies these are. */
  constructor(
    private readonly origin: string,
    private readonly send: (request: Request) => Promise<Response>,
  ) {}

  async request(url: string, init: RequestInit = {}): Promise<Response> {
    const target = new URL(url, this.origin);
    const headers = new Headers(init.headers);
    const own = target.origin === this.origin;
    if (own && this.cookies.size > 0)
      headers.set(
        "cookie",
        [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      );
    const response = await this.send(new Request(target, { ...init, headers, redirect: "manual" }));
    if (own)
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
        if (/; Max-Age=0\b/.test(cookie)) this.cookies.delete(name);
        else this.cookies.set(name, value);
      }
    return response;
  }

  /** The `Location` of a request's redirect. */
  async locationOf(url: string): Promise<string> {
    const response = await this.request(url);
    const location = response.headers.get("location");
    if (!location) throw new Error(`${response.status} ${await response.text()}`);
    return location;
  }

  /** Start at `path`, agree at the provider, and stop at the callback's URL. */
  async toCallback(path: string): Promise<string> {
    return this.locationOf(await this.locationOf(path));
  }

  /** The whole sign-in: the callback's own response. */
  async signIn(path: string): Promise<Response> {
    return this.request(await this.toCallback(path));
  }
}
