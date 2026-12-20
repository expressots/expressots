import { controller, Get, response, query } from "@expressots/adapter-express";
import { inject, provideSingleton } from "@expressots/core";
import { OAuthClient, signSessionToken, OAuthError } from "@expressots/auth";
import type { Response } from "express";

const SESSION_MAX_AGE_SECONDS = 3600;

/**
 * Google OAuth2/OIDC login. `startLogin()` produces the redirect URL with
 * the PKCE challenge; the callback validates the single-use state, exchanges
 * the code, and issues a signed session cookie so the existing guard
 * framework (`RequireAuthentication`) works untouched.
 *
 * The client is a singleton for efficiency, but the flow itself is safe
 * under any scope: pending-login state lives in the shared state store,
 * never in instance fields.
 */
@provideSingleton(GoogleOAuthClient)
export class GoogleOAuthClient {
  readonly client: OAuthClient = new OAuthClient({
    provider: "google",
    clientId: process.env.GOOGLE_CLIENT_ID ?? "missing-client-id",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri:
      process.env.GOOGLE_CALLBACK_URL ??
      "http://localhost:3000/api/auth/google/callback",
  });

  startLogin(...args: Parameters<OAuthClient["startLogin"]>) {
    return this.client.startLogin(...args);
  }

  handleCallback(...args: Parameters<OAuthClient["handleCallback"]>) {
    return this.client.handleCallback(...args);
  }
}

@controller("/auth")
export class AuthController {
  private readonly secret =
    process.env.SESSION_SECRET ?? "dev-secret-change-me-min-32-chars-long";

  constructor(
    @inject(GoogleOAuthClient) private readonly google: GoogleOAuthClient,
  ) {}

  @Get("/google")
  loginWithGoogle(@response() res: Response): void {
    const { url } = this.google.startLogin();
    res.redirect(url);
  }

  @Get("/google/callback")
  async googleCallback(
    @response() res: Response,
    @query() params: { code?: string; state?: string; error?: string },
  ): Promise<void> {
    try {
      const { profile } = await this.google.handleCallback(params);
      const sessionToken = signSessionToken(
        {
          id: profile.id,
          email: profile.email,
          name: profile.name,
          provider: profile.provider,
          roles: ["user"],
          permissions: [],
        },
        {
          secret: this.secret,
          expiresIn: SESSION_MAX_AGE_SECONDS,
          issuer: "expressots-oauth-example",
        },
      );
      res.cookie("session", sessionToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: SESSION_MAX_AGE_SECONDS * 1000,
      });
      res.redirect("/api/users/me");
    } catch (error) {
      if (error instanceof OAuthError) {
        res.status(error.statusCode ?? 502).json({ error: error.message });
        return;
      }
      throw error;
    }
  }

  @Get("/logout")
  logout(@response() res: Response): void {
    res.clearCookie("session");
    res.json({ message: "Logged out" });
  }
}
