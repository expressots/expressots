import { randomUrlSafe, pkceChallengeS256 } from "./pkce.js";
import { decodeJwtPayload } from "./jwt.js";
import { sharedStateStore, AuthorizationStateStore } from "./state-store.js";
import {
  OAuthProviderConfig,
  providerPresets,
  ProviderPresetName,
} from "./providers.js";

export interface OAuthClientOptions {
  /** Provider preset name or a fully custom provider config. */
  provider: ProviderPresetName | OAuthProviderConfig;
  clientId: string;
  clientSecret?: string;
  /**
   * Absolute callback URL registered with the provider, e.g.
   * `http://localhost:3000/api/auth/google/callback`.
   */
  redirectUri: string;
  /** Override the provider default scopes. */
  scopes?: Array<string>;
  /**
   * State store for pending authorization requests. Defaults to the
   * process-wide shared store. Safe across request-scoped instances.
   */
  stateStore?: AuthorizationStateStore;
  /** Injectable fetch implementation for testing. */
  fetchImpl?: typeof fetch;
}

export interface LoginRedirect {
  url: string;
  state: string;
}

export interface OAuthProfile {
  id: string;
  email: string;
  name: string;
  /** Provider name or "custom". */
  provider: string;
  /** Raw claims from the id token or userinfo endpoint. */
  raw: Record<string, unknown>;
}

export interface TokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
}

export class OAuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly body?: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

/**
 * OAuth2/OIDC authorization-code client with PKCE. Framework-agnostic:
 * `startLogin()` returns a redirect target, `handleCallback()` takes the
 * callback query parameters and returns the normalized profile. Wire both
 * into your controllers and store the resulting profile in the session
 * mechanism of your choice (cookie JWT, server session, database).
 *
 * All login state is kept in a process-wide store, never in instance
 * fields, so the flow completes correctly regardless of the injection
 * scope the client is bound with.
 */
export class OAuthClient {
  readonly provider: OAuthProviderConfig;
  private readonly providerName: string;
  private readonly store: AuthorizationStateStore;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: OAuthClientOptions) {
    if (typeof options.provider === "string") {
      this.provider = providerPresets[options.provider];
      this.providerName = options.provider;
    } else {
      this.provider = options.provider;
      this.providerName = "custom";
    }
    this.store = options.stateStore ?? sharedStateStore;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /**
   * Begin the authorization-code flow: generates the state nonce and
   * PKCE verifier, remembers them in the shared state store, and returns
   * the URL the browser must be redirected to.
   */
  startLogin(extraParams?: Record<string, string>): LoginRedirect {
    const state = randomUrlSafe(16);
    const codeVerifier = randomUrlSafe(32);
    this.store.save({ state, codeVerifier, createdAt: Date.now() });

    const url = new URL(this.provider.authorizationEndpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.options.clientId);
    url.searchParams.set("redirect_uri", this.options.redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", pkceChallengeS256(codeVerifier));
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set(
      "scope",
      (this.options.scopes ?? this.provider.defaultScopes).join(" "),
    );
    for (const [key, value] of Object.entries(extraParams ?? {})) {
      url.searchParams.set(key, value);
    }
    return { url: url.toString(), state };
  }

  /**
   * Complete the flow. Validates the single-use state, exchanges the
   * authorization code for tokens, and resolves the normalized profile
   * from the OIDC id token or the userinfo endpoint.
   *
   * @throws OAuthError for invalid state, missing code, provider errors
   */
  async handleCallback(query: {
    code?: string;
    state?: string;
    error?: string;
  }): Promise<{ profile: OAuthProfile; tokens: TokenResponse }> {
    if (query.error) {
      throw new OAuthError(`Authorization denied: ${query.error}`);
    }
    if (!query.code || !query.state) {
      throw new OAuthError("Callback missing code or state", 400);
    }
    const pending = this.store.consume(query.state);
    if (!pending) {
      throw new OAuthError("Invalid or expired state parameter", 400);
    }

    const tokens = await this.exchangeCode(query.code, pending.codeVerifier);
    const profile = await this.resolveProfile(tokens);
    return { profile, tokens };
  }

  /** Exchange an authorization code for tokens, adding the PKCE verifier. */
  async exchangeCode(
    code: string,
    codeVerifier: string,
  ): Promise<TokenResponse> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.options.redirectUri,
      client_id: this.options.clientId,
      code_verifier: codeVerifier,
    });
    if (this.options.clientSecret) {
      body.set("client_secret", this.options.clientSecret);
    }
    const response = await this.fetchImpl(this.provider.tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: body.toString(),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new OAuthError(
        `Token exchange failed: HTTP ${response.status}`,
        response.status,
        text,
      );
    }
    let tokens: TokenResponse;
    try {
      tokens = JSON.parse(text) as TokenResponse;
    } catch {
      throw new OAuthError(
        "Token endpoint returned malformed JSON",
        response.status,
        text,
      );
    }
    if (!tokens.access_token) {
      throw new OAuthError(
        "Token response missing access_token",
        response.status,
        text,
      );
    }
    return tokens;
  }

  private async resolveProfile(tokens: TokenResponse): Promise<OAuthProfile> {
    let raw: Record<string, unknown> | undefined;

    if (this.provider.oidc && tokens.id_token) {
      try {
        raw = decodeJwtPayload(tokens.id_token);
      } catch {
        raw = undefined;
      }
    }

    if (!raw && this.provider.userInfoEndpoint) {
      const response = await this.fetchImpl(this.provider.userInfoEndpoint, {
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          accept: "application/json",
        },
      });
      if (!response.ok) {
        throw new OAuthError(
          `Userinfo request failed: HTTP ${response.status}`,
          response.status,
        );
      }
      raw = (await response.json()) as Record<string, unknown>;
    }

    if (!raw) {
      throw new OAuthError(
        "Could not resolve user profile: no id token and no userinfo endpoint",
      );
    }

    const mapped = this.provider.mapProfile(raw);
    return { ...mapped, provider: this.providerName };
  }
}
