/**
 * OAuth2/OIDC provider endpoint presets. The generic "oidc" provider is
 * configured from a discovery document URL at runtime; Google and GitHub
 * ship with well-known endpoints.
 */
export interface OAuthProviderConfig {
  /** Endpoint the browser is redirected to in order to start login. */
  authorizationEndpoint: string;
  /** Endpoint the server exchanges the authorization code against. */
  tokenEndpoint: string;
  /**
   * Endpoint returning the user profile as JSON. For OIDC providers the
   * id token already carries the profile; this is still required for
   * OAuth2-only providers such as GitHub.
   */
  userInfoEndpoint?: string;
  /**
   * Whether the provider is OIDC-compliant (returns an id_token).
   * Used to decide where the profile is read from by default.
   */
  oidc: boolean;
  /** Default scopes requested when the caller does not override them. */
  defaultScopes: Array<string>;
  /**
   * Maps the raw userinfo/id-token payload into the normalized
   * {@link OAuthProfile}. Providers differ in field names.
   */
  mapProfile: (raw: Record<string, unknown>) => {
    id: string;
    email: string;
    name: string;
    raw: Record<string, unknown>;
  };
}

export const googleProvider: OAuthProviderConfig = {
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
  userInfoEndpoint: "https://openidconnect.googleapis.com/v1/userinfo",
  oidc: true,
  defaultScopes: ["openid", "email", "profile"],
  mapProfile: (raw) => ({
    id: String(raw.sub ?? ""),
    email: String(raw.email ?? ""),
    name: String(raw.name ?? raw.email ?? ""),
    raw,
  }),
};

export const githubProvider: OAuthProviderConfig = {
  authorizationEndpoint: "https://github.com/login/oauth/authorize",
  tokenEndpoint: "https://github.com/login/oauth/access_token",
  userInfoEndpoint: "https://api.github.com/user",
  oidc: false,
  defaultScopes: ["read:user", "user:email"],
  mapProfile: (raw) => ({
    id: String(raw.id ?? ""),
    email: String(raw.email ?? ""),
    name: String(raw.name ?? raw.login ?? ""),
    raw,
  }),
};

export const providerPresets = {
  google: googleProvider,
  github: githubProvider,
} as const;

export type ProviderPresetName = keyof typeof providerPresets;

/**
 * Build a provider config for any OIDC-compliant issuer by fetching its
 * discovery document (`<issuer>/.well-known/openid-configuration`).
 */
export async function discoverOidcProvider(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthProviderConfig> {
  const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(
      `OIDC discovery failed for ${issuer}: HTTP ${response.status}`,
    );
  }
  const doc = (await response.json()) as Record<string, unknown>;
  for (const key of ["authorization_endpoint", "token_endpoint"] as const) {
    if (typeof doc[key] !== "string") {
      throw new Error(`OIDC discovery document missing ${key}`);
    }
  }
  return {
    authorizationEndpoint: doc.authorization_endpoint as string,
    tokenEndpoint: doc.token_endpoint as string,
    userInfoEndpoint: doc.userinfo_endpoint as string | undefined,
    oidc: true,
    defaultScopes: ["openid", "email", "profile"],
    mapProfile: (raw) => ({
      id: String(raw.sub ?? ""),
      email: String(raw.email ?? ""),
      name: String(raw.name ?? raw.email ?? ""),
      raw,
    }),
  };
}
