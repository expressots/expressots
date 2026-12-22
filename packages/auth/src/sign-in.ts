/** The sign-in flow: to the provider, back, and into a session. */

import {
  AppError,
  FrameworkError,
  errorTypeUriForStatus,
  type Identity,
} from "@expressots/core/next";
import type { AuthOptions, Profile, SignInHandler } from "./auth.js";
import { CookieSigner, readCookie, setCookie } from "./cookies.js";
import { challengeOf, randomText, sameText, utf8 } from "./encoding.js";
import { ProviderClient, isSafeUrl } from "./provider-client.js";

/** How long a user has to finish at the provider. */
const SIGN_IN_SECONDS = 600;
const MAX_RETURN_TO = 2048;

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

const redirect = (location: string, ...cookies: Array<string>): Response => {
  const headers = new Headers({
    location,
    "cache-control": "no-store",
    // The callback's URL holds the code: no page it leads to is told.
    "referrer-policy": "no-referrer",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
};

/** A route's path as the caller wrote it, with no slash at the end. */
const pathOf = (request: Request): string => new URL(request.url).pathname.replace(/\/+$/, "");

export class SignIn {
  private readonly cookies = new CookieSigner();
  private readonly clients: ReadonlyMap<string, ProviderClient>;
  private readonly maxAge: number;
  private origin = "";

  constructor(
    private readonly options: AuthOptions<unknown>,
    private readonly handler: SignInHandler<unknown> | undefined,
  ) {
    this.clients = new Map(options.providers.map((entry) => [entry.id, new ProviderClient(entry)]));
    this.maxAge = options.sessionMaxAge ?? 8 * 60 * 60;
  }

  /** Stops the start when a secret or an address is missing. Names each one, and repeats no value. */
  async bootstrap(): Promise<void> {
    const { origin, secret, providers } = this.options;
    const wrong: Array<string> = [];
    if (!isSafeUrl(origin) || new URL(origin).origin !== origin.replace(/\/$/, ""))
      wrong.push(
        'origin: the address users open, with no path, e.g. "https://app.example.com" (http only for localhost)',
      );
    if (typeof secret !== "string" || utf8(secret).length < 32)
      wrong.push("secret: at least 32 random bytes, e.g. from `openssl rand -hex 32`");
    for (const { id, clientId, clientSecret, issuer, endpoints } of providers) {
      if (!clientId) wrong.push(`${id}'s clientId: from the provider's console`);
      if (!clientSecret) wrong.push(`${id}'s clientSecret: from the provider's console`);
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
        fix: `Set these, from the environment:\n    - ${wrong.join("\n    - ")}`,
      });
    this.origin = new URL(origin as string).origin;
    await this.cookies.load(secret as string);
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
    return this.answer(request, async () => {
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
      const cookie = (await this.cookies.sign("signin", pending, SIGN_IN_SECONDS)) as string;
      return redirect(url.href, setCookie("signin", cookie, SIGN_IN_SECONDS));
    });
  }

  /** `GET /auth/<provider>/callback`: the browser is back, with a code. */
  finish(id: string, call: Call): Promise<Response> {
    return this.answer(
      call.request,
      async () => {
        const { request, query, env } = call;
        const cookie = readCookie(request, "signin");
        const pending =
          cookie && ((await this.cookies.read("signin", cookie)) as Pending | undefined);
        // The cookie says this browser asked for this sign-in: without it, a
        // link could sign a victim in to an attacker's account (login CSRF).
        if (
          !pending ||
          pending.provider !== id ||
          typeof query.state !== "string" ||
          !sameText(query.state, pending.state)
        )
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

        const { claims, ...user } = await client.userOf({
          code: query.code,
          verifier: pending.verifier,
          nonce: pending.nonce,
          redirectUri: `${this.origin}${pathOf(request)}`,
        });
        const profile: Profile = { id: `${id}:${user.subject}`, provider: id, ...user };
        const result = this.handler
          ? await this.handler.handle(profile, { claims, request, env })
          : { details: profile };
        if (!result) throw refused("This account may not sign in here.", 403);
        if (result instanceof Response) return result;
        const session = await this.cookies.sign(
          "session",
          { details: result.details, roles: result.roles },
          this.maxAge,
        );
        if (!session)
          throw new FrameworkError(
            "The session is larger than the 4096 bytes a browser keeps in a cookie.",
            "EXP1011",
            { requestedBy: "onSignIn", fix: "Return less in details, e.g. only the user's id." },
          );
        return redirect(pending.returnTo, setCookie("session", session, this.maxAge));
      },
      true,
    );
  }

  /** `POST /auth/logout`: forget the session. */
  signOut({ request, query }: Call): Promise<Response> {
    return this.answer(request, async () => {
      // A form on another site must not sign users out.
      const from = request.headers.get("origin");
      if (from !== null && from !== this.origin)
        throw refused(`Sign out from a page of ${this.origin}.`, 403);
      const cookie = setCookie("session");
      if (query.returnTo === undefined)
        return new Response(null, {
          status: 204,
          headers: { "set-cookie": cookie, "cache-control": "no-store" },
        });
      const returnTo = this.localUrl(query.returnTo);
      if (!returnTo) throw refused('returnTo must be a path of this application, e.g. "/".');
      return redirect(returnTo, cookie);
    });
  }

  /** Who the session cookie says is calling. */
  callerOf(request: Request): undefined | Promise<Identity<unknown> | undefined> {
    const cookie = readCookie(request, "session");
    // No promise for an anonymous caller.
    return cookie === undefined
      ? undefined
      : (this.cookies.read("session", cookie) as Promise<Identity<unknown> | undefined>);
  }

  /**
   * Run a route, and answer its failure here: a refusal is never cached, and
   * a callback spends its sign-in cookie however it ends.
   */
  private async answer(
    request: Request,
    run: () => Promise<Response>,
    spend = false,
  ): Promise<Response> {
    let response: Response;
    try {
      const made = await run();
      // A handler's own Response may have headers that cannot change.
      response = spend ? new Response(made.body, made) : made;
      if (spend && !response.headers.has("cache-control"))
        response.headers.set("cache-control", "no-store");
    } catch (error) {
      response = this.failure(request, error);
    }
    if (spend) response.headers.append("set-cookie", setCookie("signin"));
    return response;
  }

  private failure(request: Request, error: unknown): Response {
    const known = error instanceof AppError;
    const status = known ? error.status : 500;
    if (status >= 500) console.error("[expressots] A sign-in failed.", error);
    const errorCode = known ? error.errorCode : "EXP2002";
    if (this.options.errorPath) {
      const url = new URL(this.options.errorPath, this.origin);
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
        headers: { "content-type": "application/problem+json", "cache-control": "no-store" },
      },
    );
  }
}
