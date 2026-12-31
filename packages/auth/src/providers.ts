/**
 * The providers, as data. Google's and GitHub's endpoints are from
 * flaviomartil's #1062.
 */

/** Where a provider answers. */
export interface Endpoints {
  readonly authorization: string;
  readonly token: string;
  /** Its public keys: needed with an `issuer`. */
  readonly keys?: string;
  /** How the client secret is sent to the token endpoint. Defaults to `"post"`. */
  readonly secretIn?: "basic" | "post";
}

/** Who signed in, as one provider tells it. */
export interface ProviderUser {
  /** The provider's own id of the user: never an email or a login, which can change hands. */
  readonly subject: string;
  readonly name?: string;
  readonly email?: string;
  /** Whether the provider checked that the user owns the email. */
  readonly emailVerified: boolean;
  /** What else the provider said. */
  readonly claims: Readonly<Record<string, unknown>>;
}

/**
 * A sign-in provider. `google()`, `github()` and `oidc()` make one; write
 * one yourself for an OAuth provider with an API of its own.
 * @public API
 */
export interface Provider {
  /** Unique in the application: it is in the routes and in every account's id. */
  readonly id: string;
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  readonly scopes: ReadonlyArray<string>;
  /** Extra authorize parameters, e.g. `{ prompt: "select_account" }`. */
  readonly params?: Readonly<Record<string, string>>;
  /** For OpenID Connect: the user comes from an ID token this issuer signed. */
  readonly issuer?: string;
  /** Left out, they are read from the issuer's discovery document. */
  readonly endpoints?: Endpoints;
  /** For OAuth without OpenID Connect: ask the provider's API who the user is. */
  readonly user?: (get: (url: string) => Promise<unknown>) => Promise<ProviderUser>;
}

/** A claim that should be a text: any other value counts as not sent. */
export const asText = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/**
 * What a provider gave you when you registered the application. Pass them
 * from the environment: a missing one stops the start (EXP1011).
 * @public API
 */
export interface ProviderOptions {
  clientId: string | undefined;
  clientSecret: string | undefined;
  /** In place of the provider's usual ones. */
  scopes?: ReadonlyArray<string>;
  /** Extra authorize parameters, e.g. `{ prompt: "select_account" }`. */
  params?: Readonly<Record<string, string>>;
}

/**
 * Sign in with Google.
 * @public API
 */
export function google(options: ProviderOptions): Provider {
  return {
    id: "google",
    scopes: ["openid", "email", "profile"],
    issuer: "https://accounts.google.com",
    endpoints: {
      authorization: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      keys: "https://www.googleapis.com/oauth2/v3/certs",
    },
    ...options,
  };
}

/**
 * Sign in with GitHub: OAuth, so the user comes from its API.
 * @public API
 */
export function github(options: ProviderOptions): Provider {
  return {
    id: "github",
    scopes: ["read:user", "user:email"],
    endpoints: {
      authorization: "https://github.com/login/oauth/authorize",
      token: "https://github.com/login/oauth/access_token",
    },
    user: async (get): Promise<ProviderUser> => {
      const claims = (await get("https://api.github.com/user")) as Record<string, unknown>;
      // The profile's email is whatever the user shows; this list says which is verified.
      const emails = (await get("https://api.github.com/user/emails")) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const primary = emails.find((entry) => entry.primary);
      return {
        subject: Number.isSafeInteger(claims.id) ? String(claims.id) : "",
        name: asText(claims.name) ?? asText(claims.login),
        email: primary?.email,
        emailVerified: primary?.verified === true,
        claims,
      };
    },
    ...options,
  };
}

/**
 * Sign in with any OpenID Connect provider: Keycloak, Auth0, Entra ID, Okta
 * and others. Its endpoints and keys come from its discovery document.
 *
 * @example
 * ```typescript
 * oidc({ id: "keycloak", issuer: "https://id.example.com/realms/main", clientId, clientSecret })
 * ```
 * @public API
 */
export function oidc(
  options: ProviderOptions & {
    /** Unique in the application: it is in the routes and in every account's id. */
    id: string;
    /** Exactly as the provider's discovery document writes it. */
    issuer: string | undefined;
  },
): Provider {
  return {
    scopes: ["openid", "email", "profile"],
    ...options,
    // Left undefined, a missing issuer would look like plain OAuth.
    issuer: options.issuer ?? "",
  };
}
