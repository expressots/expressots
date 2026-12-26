/** The sign-in flow: to the provider, back, and into a session. */

import {
  AppError,
  ENVIRONMENT,
  FrameworkError,
  errorTypeUriForStatus,
  log,
  type Identity,
} from "@expressots/core/next";
import type { AuthOptions, Profile, SignInHandler } from "./auth.js";
import { CookieSigner, cookieName, cookiesOf, readCookie, setCookie } from "./cookies.js";
import { challengeOf, randomText, sameText, utf8 } from "./encoding.js";
import { holdsPromise, isPromise } from "./promises.js";
import { ProviderClient, isSafeUrl } from "./provider-client.js";

/** How long a user has to finish at the provider. */
const SIGN_IN_SECONDS = 600;
const MAX_RETURN_TO = 2048;
/**
 * The characters of other tabs' sign-in cookies a browser keeps. Past it the
 * oldest go: Node refuses a request whose headers pass 16 KiB.
 */
const MAX_PENDING = 6000;
/** The scheme a 401 names: a session cookie is what is missing. */
export const SCHEME = "Cookie";
const SESSION = cookieName("session");
/** `Response` as it was when this module was loaded: a library may replace the global one. */
const LoadedResponse = globalThis.Response;

/** What the browser carries to the provider and back, signed. */
interface Pending {
  provider: string;
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

/** What a route's handler passes on. */
interface Call {
  readonly request: Request;
  readonly query: Record<string, string | Array<string>>;
  readonly env: unknown;
}

const refused = (message: string, status = 400): AppError =>
  new AppError(message, status, { errorCode: "EXP2007" });

/** A promise nobody awaited: it would count as an answer, or be kept as `{}`. */
const unawaited = (requestedBy: string, field: string): FrameworkError =>
  new FrameworkError(`${requestedBy} gave a promise in ${field}.`, "EXP4016", {
    requestedBy,
    why: "a promise does not say who is calling.",
    fix: `\`await\` what goes into ${field} before you return it.`,
  });

/** `Set-Cookie` values by cookie name: what a route's answer will carry, however it ends. */
type Cookies = Map<string, string>;

const redirect = (location: string): Response =>
  // The callback's URL holds the code: no page it leads to is told.
  new Response(null, { status: 303, headers: { location, "referrer-policy": "no-referrer" } });

/** A route's path as the caller wrote it, with no slash at the end. */
const pathOf = (request: Request): string => new URL(request.url).pathname.replace(/\/+$/, "");

/** The environment of the application each request came to. */
const environments = /* @__PURE__ */ new WeakMap<Request, string | undefined>();

/**
 * Middleware of the sign-in's routes: `ctx` knows what `createApp()` was
 * given as `environment`, which a handler is not told.
 */
export function noteEnvironment(request: Request, ctx: object): void {
  environments.set(request, (ctx as { [ENVIRONMENT]?: string })[ENVIRONMENT]);
}

export class SignIn {
  private readonly cookies = new CookieSigner();
  private readonly clients: ReadonlyMap<string, ProviderClient>;
  private readonly maxAge: number;
  private origin = "";
  private errorUrl: string | undefined;

  constructor(
    private readonly options: AuthOptions<unknown>,
    private readonly handler: SignInHandler<unknown> | undefined,
  ) {
    this.clients = new Map(options.providers.map((entry) => [entry.id, new ProviderClient(entry)]));
    this.maxAge = options.sessionMaxAge ?? 8 * 60 * 60;
  }

  /** Stops the start when a secret or an address is missing. Names each one, and repeats no value. */
  async bootstrap(): Promise<void> {
    const { origin, secret, providers, errorPath } = this.options;
    const wrong: Array<string> = [];
    if (!isSafeUrl(origin) || new URL(origin).origin !== origin.replace(/\/$/, ""))
      wrong.push(
        'origin: the address users open, with no path, e.g. "https://app.example.com" (http only for localhost)',
      );
    else {
      this.origin = new URL(origin).origin;
      this.errorUrl = this.localUrl(errorPath);
      if (errorPath !== undefined && !this.errorUrl)
        wrong.push('errorPath: a path of this application, e.g. "/login"');
    }
    const secrets = Array.isArray(secret) ? secret : [secret];
    if (
      secrets.length === 0 ||
      secrets.some((entry) => typeof entry !== "string" || utf8(entry).length < 32)
    )
      wrong.push(
        "secret: at least 32 random bytes (each, in a list), e.g. from `openssl rand -hex 32`",
      );
    for (const { id, clientId, clientSecret, issuer, endpoints } of providers) {
      if (!clientId || isPromise(clientId))
        wrong.push(`${id}'s clientId: from the provider's console`);
      if (!clientSecret || isPromise(clientSecret))
        wrong.push(`${id}'s clientSecret: from the provider's console`);
      if (issuer !== undefined && !isSafeUrl(issuer))
        wrong.push(`${id}'s issuer: an https URL (http only for localhost)`);
      const { authorization, token, keys = token } = endpoints ?? {};
      if (endpoints && ![authorization, token, keys].every(isSafeUrl))
        wrong.push(`${id}'s endpoints: https URLs (http only for localhost)`);
    }
    if (wrong.length > 0)
      throw new FrameworkError("createAuth() is missing settings it needs.", "EXP1011", {
        requestedBy: "createAuth()",
        why: "a sign-in that starts without them is not safe, so there are no default values.",
        fix: `Set these, from the environment, each a value and not a promise:\n    - ${wrong.join("\n    - ")}`,
      });
    await this.cookies.load(secrets, this.origin);
  }

  /** The whole URL of a path of this application, or `undefined` when it leads elsewhere. */
  private localUrl(path: unknown): string | undefined {
    if (typeof path !== "string" || !path.startsWith("/")) return undefined;
    if (!URL.canParse(path, this.origin)) return undefined;
    // Always sent whole: "/.//evil.example" is a path of this origin, but as
    // a relative Location ("//evil.example") it would be another site.
    const url = new URL(path, this.origin);
    return url.origin === this.origin && url.href.length <= MAX_RETURN_TO ? url.href : undefined;
  }

  /** `GET /auth/<provider>`: send the browser to the provider. */
  start(id: string, { request, query }: Call): Promise<Response> {
    return this.answer(request, async (cookies) => {
      const returnTo = this.localUrl(query.returnTo ?? "/");
      if (!returnTo) throw refused('returnTo must be a path of this application, e.g. "/home".');
      const client = this.clients.get(id)!;
      const { provider } = client;
      const { authorization } = await client.endpoints();
      const pending: Pending = {
        provider: id,
        state: randomText(),
        nonce: randomText(),
        verifier: randomText(),
        returnTo,
      };
      const url = new URL(authorization);
      const scopes = new Set(provider.scopes);
      if (provider.issuer !== undefined) scopes.add("openid");
      const params: Record<string, string> = {
        ...provider.params,
        // After the application's own, which createAuth() also checked.
        response_type: "code",
        client_id: provider.clientId as string,
        redirect_uri: `${this.origin}${pathOf(request)}/callback`,
        scope: [...scopes].join(" "),
        state: pending.state,
        code_challenge: await challengeOf(pending.verifier),
        code_challenge_method: "S256",
        ...(provider.issuer === undefined ? {} : { nonce: pending.nonce }),
      };
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
      const cookie = await this.cookies.sign("signin", pending, SIGN_IN_SECONDS);
      if (!cookie) throw refused("returnTo is too long.");
      const others = cookiesOf(request, `${cookieName("signin")}-`);
      let size = others.reduce((sum, [name, value]) => sum + name.length + value.length, 0);
      for (const [name, value] of others) {
        if (size <= MAX_PENDING) break;
        size -= name.length + value.length;
        cookies.set(name, setCookie(name));
      }
      const name = cookieName("signin", pending.state);
      cookies.set(name, setCookie(name, cookie, SIGN_IN_SECONDS));
      return redirect(url.href);
    });
  }

  /** `GET /auth/<provider>/callback`: the browser is back, with a code. */
  finish(id: string, call: Call): Promise<Response> {
    return this.answer(call.request, async (cookies) => {
      const { request, query, env } = call;
      const state = typeof query.state === "string" ? query.state : "";
      const name = cookieName("signin", state);
      const cookie = readCookie(request, name);
      // Spent now, however this ends.
      if (cookie !== undefined) cookies.set(name, setCookie(name));
      const pending =
        cookie && ((await this.cookies.read("signin", cookie)) as Pending | undefined);
      // The cookie says this browser asked for this sign-in: without it, a
      // link could sign a victim in to an attacker's account (login CSRF).
      if (!pending || pending.provider !== id || !sameText(state, pending.state))
        throw refused(
          `This sign-in expired, or did not start in this browser at ${this.origin}. Sign in again.`,
        );
      const client = this.clients.get(id)!;
      const { issuer } = client.provider;
      // RFC 9207: a provider that says who it is must be the one asked.
      if (issuer !== undefined && query.iss !== undefined && query.iss !== issuer)
        throw refused("Another provider answered this sign-in. Sign in again.");
      if (typeof query.code !== "string" || query.code === "" || query.error !== undefined)
        throw refused(`The sign-in with ${id} was cancelled or refused there. Sign in again.`);

      const found = await client.userOf({
        code: query.code,
        verifier: pending.verifier,
        nonce: pending.nonce,
        redirectUri: `${this.origin}${pathOf(request)}`,
      });
      for (const [field, value] of Object.entries(found))
        if (isPromise(value)) throw unawaited(`${id}'s user()`, field);
      const { claims, ...user } = found;
      const profile: Profile = { id: `${id}:${user.subject}`, provider: id, ...user };
      // Someone has signed in. Until they get a session, this browser has
      // none: the last user's must not outlive a refusal of this one.
      cookies.set(SESSION, setCookie(SESSION));
      const result = this.handler
        ? await this.handler.handle(profile, { claims, request, env })
        : { details: profile };
      if (!result) throw refused("This account may not sign in here.", 403);
      if (result instanceof LoadedResponse || result instanceof Response) return result;
      // An AppError has `details` too, and has to be thrown.
      if (!("details" in result) || result instanceof Error)
        throw new FrameworkError("onSignIn gave an Error or no details.", "EXP4016", {
          why: "that is no caller.",
          fix: "Return { details, roles }, or undefined to refuse the sign-in. Throw an error, do not return it.",
        });
      for (const field of ["details", "roles"] as const)
        if (holdsPromise(result[field])) throw unawaited("onSignIn", field);
      const session = await this.cookies.sign(
        "session",
        // JSON drops `undefined`, and a session without details is no caller.
        { details: result.details ?? null, roles: result.roles },
        this.maxAge,
      );
      if (!session)
        throw new FrameworkError(
          "The session is larger than the 4096 bytes a browser keeps in a cookie.",
          "EXP1011",
          { requestedBy: "onSignIn", fix: "Return less in details, e.g. only the user's id." },
        );
      cookies.set(SESSION, setCookie(SESSION, session, this.maxAge));
      return redirect(pending.returnTo);
    });
  }

  /** `POST /auth/logout`: forget the session. */
  signOut({ request, query }: Call): Promise<Response> {
    return this.answer(request, async (cookies) => {
      // A form on another site must not sign users out. A page whose
      // referrer policy is no-referrer sends "Origin: null" to its own site,
      // so what the browser says of the site counts first.
      const site = request.headers.get("sec-fetch-site");
      const from = request.headers.get("origin");
      if (site ? site !== "same-origin" && site !== "none" : from !== null && from !== this.origin)
        throw refused(`Sign out from a page of ${this.origin}.`, 403);
      const returnTo = this.localUrl(query.returnTo);
      if (query.returnTo !== undefined && !returnTo)
        throw refused('returnTo must be a path of this application, e.g. "/".');
      cookies.set(SESSION, setCookie(SESSION));
      return returnTo ? redirect(returnTo) : new Response(null, { status: 204 });
    });
  }

  /** Who the session cookie says is calling. */
  callerOf(request: Request): undefined | Promise<Identity<unknown> | undefined> {
    const cookie = readCookie(request, SESSION);
    // No promise for an anonymous caller.
    return cookie === undefined
      ? undefined
      : (this.cookies.read("session", cookie) as Promise<Identity<unknown> | undefined>);
  }

  /** Run a route and answer its failure here. No answer is cached, and each carries the route's cookies. */
  private async answer(
    request: Request,
    run: (cookies: Cookies) => Promise<Response>,
  ): Promise<Response> {
    const cookies: Cookies = new Map();
    const made = await run(cookies).catch((error: unknown) => this.failure(request, error));
    // A copy: a handler's own Response may have headers that cannot change.
    const response = new Response(made.body, made);
    if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
    for (const cookie of cookies.values()) response.headers.append("set-cookie", cookie);
    return response;
  }

  private failure(request: Request, error: unknown): Response {
    const known = error instanceof AppError;
    const status = known ? error.status : 500;
    // The error alone: the request's query holds the code and the state.
    if (status >= 500) log(environments.get(request), "error", "A sign-in failed", { error });
    const errorCode = known ? error.errorCode : "EXP2002";
    if (this.errorUrl) {
      const url = new URL(this.errorUrl);
      if (errorCode) url.searchParams.set("error", errorCode);
      return redirect(url.href);
    }
    return new Response(
      JSON.stringify({
        type: errorTypeUriForStatus(status),
        title: "Sign-in failed",
        status,
        detail: known ? error.message : "An unexpected error occurred.",
        // The path alone: the query holds the code.
        instance: new URL(request.url).pathname,
        ...(errorCode ? { errorCode } : {}),
      }),
      {
        status,
        headers: {
          "content-type": "application/problem+json",
          ...(status === 401 ? { "www-authenticate": SCHEME } : {}),
        },
      },
    );
  }
}
