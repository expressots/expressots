/** `createAuth()`: the routes and the authenticator of a sign-in, from its options. */

import {
  FrameworkError,
  createModule,
  defineController,
  inject,
  token,
  type Authenticator,
  type Class,
  type Identity,
  type ModuleRecord,
  type RouteDeclaration,
} from "@expressots/core/next";
import { isPromise } from "./promises.js";
import type { Provider, ProviderUser } from "./providers.js";
import { SCHEME, SignIn, noteEnvironment } from "./sign-in.js";

/**
 * Who signed in: the session's `principal.details`, unless `onSignIn`
 * returns the application's own.
 * @public API
 */
export interface Profile extends Omit<ProviderUser, "claims"> {
  /** `"<provider>:<subject>"`: the key to store an account by. Never use the email for that. */
  readonly id: string;
  /** The provider's id, e.g. `"google"`. */
  readonly provider: string;
}

/**
 * What {@link SignInHandler.handle} gets beside the profile.
 * @public API
 */
export interface SignInContext {
  /** Everything the provider said: the ID token's claims, or the API's answer. */
  readonly claims: Readonly<Record<string, unknown>>;
  readonly request: Request;
  readonly env: unknown;
}

/**
 * Turns a provider's profile into a user of the application. Mark the class
 * `@provideSingleton()`; it can `inject()`.
 * @public API
 */
export interface SignInHandler<T = unknown> {
  /**
   * Return the identity to keep in the session cookie, as small as it can
   * be; `undefined` to refuse the account (403); or a `Response` that starts
   * a session of the application's own. Throw an `AppError` to answer with
   * it: a returned error is a 500 (EXP4016), and so is a promise in
   * `details` or `roles`.
   */
  handle(
    profile: Profile,
    context: SignInContext,
  ): Identity<T> | Response | undefined | Promise<Identity<T> | Response | undefined>;
}

/**
 * Options of {@link createAuth}.
 * @public API
 */
export interface AuthOptions<T = Profile> {
  /** The address users open, with no path: `"https://app.example.com"`, `"http://localhost:3000"`. */
  origin: string | undefined;
  /**
   * Signs the cookies: at least 32 random bytes, its own for each deployment.
   * To change it without signing everyone out, list the new one, then the old.
   */
  secret: string | ReadonlyArray<string | undefined> | undefined;
  providers: ReadonlyArray<Provider>;
  /** Finds or creates the application's user, and gives roles. Left out, the session holds the {@link Profile}. */
  onSignIn?: Class<SignInHandler<T>>;
  /** A page for failed sign-ins, given `?error=<code>`. Left out, they answer with a problem document. */
  errorPath?: string;
  /** Seconds until the user signs in again. Defaults to 8 hours. */
  sessionMaxAge?: number;
}

/**
 * What {@link createAuth} makes.
 * @public API
 */
export interface Auth<T = Profile> {
  /** `GET /auth/<provider>`, `GET /auth/<provider>/callback` and `POST /auth/logout`. */
  readonly module: ModuleRecord;
  /** For `createApp(..., { authenticate })`. */
  readonly authenticator: Class<Authenticator<T>>;
}

/** What the flow sets itself, or what could replace it (RFC 9101). */
const RESERVED = [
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
];

/** Where an option is a promise or has one directly in it, e.g. `"params.prompt"`. */
const promiseIn = (name: string, value: unknown): string | undefined =>
  isPromise(value)
    ? name
    : Object.entries(value ?? {})
        .filter(([, entry]) => isPromise(entry))
        .map(([key]) => `${name}.${key}`)[0];

/** Stop on what is wrong in the code itself; `bootstrap()` checks what comes from the environment. */
function checkOptions({ providers, sessionMaxAge }: AuthOptions<unknown>): void {
  const stop = (summary: string, fix: string): never => {
    throw new FrameworkError(summary, "EXP1011", { requestedBy: "createAuth()", fix });
  };
  if (providers.length === 0)
    stop("createAuth() has no providers.", "List one, e.g. providers: [google({ ... })].");
  const seen = new Set<string>();
  for (const { id, scopes, params, issuer, endpoints, user } of providers) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || id === "logout")
      stop(
        `"${id}" cannot be a provider's id.`,
        'Use lower-case letters, digits and dashes, and not "logout": the id is in the routes.',
      );
    if (seen.has(id))
      stop(
        `Two providers have the id "${id}".`,
        "Give each its own id: accounts are told apart by it.",
      );
    seen.add(id);
    const pending = promiseIn("scopes", scopes) ?? promiseIn("params", params);
    if (pending)
      stop(`${id}'s ${pending} is a promise.`, `\`await\` it before you call createAuth().`);
    // A string would be split into letters.
    if (!Array.isArray(scopes) || !scopes.every((scope) => typeof scope === "string"))
      stop(
        `${id}'s scopes are not a list of strings.`,
        'Write them as a list, e.g. scopes: ["openid", "email"].',
      );
    const reserved = RESERVED.filter((name) => Object.hasOwn(params ?? {}, name));
    if (reserved.length > 0)
      stop(
        `${id}'s params set ${reserved.join(", ")}, which the sign-in sets itself.`,
        "Remove them from params. For scopes, use the scopes option.",
      );
    if (
      issuer === undefined ? !endpoints || typeof user !== "function" : endpoints && !endpoints.keys
    )
      stop(
        `${id} does not say how to find out who signed in.`,
        "Give it an issuer (with endpoints, endpoints.keys too), or endpoints and user().",
      );
    if (![undefined, "basic", "post"].includes(endpoints?.secretIn))
      stop(`${id}'s endpoints.secretIn is unknown.`, 'Use "basic" or "post".');
  }
  if (sessionMaxAge !== undefined && !(Number.isInteger(sessionMaxAge) && sessionMaxAge > 0))
    stop("sessionMaxAge is not a number of seconds.", "Use a whole number, e.g. 3600.");
}

/**
 * Sign in with Google, GitHub or any OpenID Connect provider.
 *
 * @example
 * ```typescript
 * export const auth = createAuth({
 *   origin: process.env.APP_ORIGIN,
 *   secret: process.env.AUTH_SECRET,
 *   providers: [
 *     google({
 *       clientId: process.env.GOOGLE_CLIENT_ID,
 *       clientSecret: process.env.GOOGLE_CLIENT_SECRET,
 *     }),
 *   ],
 * });
 *
 * export const app = createApp([AppModule, auth.module], {
 *   authenticate: auth.authenticator,
 *   guards: [requireAuth()],
 * });
 * // Link to /auth/google. A handler's principal.details is the Profile.
 * ```
 * @throws FrameworkError EXP1011: at once for a mistake in the options, and
 *   when the application starts for a missing secret.
 * @public API
 */
export function createAuth<T = Profile>(options: AuthOptions<T>): Auth<T> {
  checkOptions(options);
  const SIGN_IN = token<SignIn>("SignIn");
  const { onSignIn } = options;

  const controller = defineController("/auth", {
    name: "AuthController",
    scope: "application",
    deps: { signIn: SIGN_IN },
    routes: (route) => {
      const open = { public: true, middleware: [noteEnvironment] };
      const routes: Record<string, RouteDeclaration<{ signIn: typeof SIGN_IN }>> = {
        logout: route.POST("/logout", open, (input, { signIn }) => signIn.signOut(input)),
      };
      // A route each, so describe(), inspect and Studio list the providers.
      for (const { id } of options.providers) {
        routes[id] = route.GET(`/${id}`, open, (input, { signIn }) => signIn.start(id, input));
        // No id has a slash, so this name is never another provider's.
        routes[`${id}/callback`] = route.GET(`/${id}/callback`, open, (input, { signIn }) =>
          signIn.finish(id, input),
        );
      }
      return routes;
    },
  });

  class SessionAuthenticator implements Authenticator<T> {
    readonly scheme = SCHEME;
    private readonly signIn = inject(SIGN_IN);
    authenticate(request: Request): undefined | Promise<Identity<T> | undefined> {
      return this.signIn.callerOf(request) as undefined | Promise<Identity<T> | undefined>;
    }
  }

  return Object.freeze({
    module: createModule(
      [
        controller,
        {
          provide: SIGN_IN,
          useFactory: () => new SignIn(options, onSignIn && inject(onSignIn)),
          scope: "application",
        },
      ],
      { name: "AuthModule" },
    ),
    authenticator: SessionAuthenticator,
  });
}
