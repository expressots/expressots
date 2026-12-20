import type { AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";
import { verifySessionToken } from "@expressots/auth";
import type { NextFunction, Request, Response } from "express";
import { AppPrincipal, UserDetails } from "./app-principal";

const ANONYMOUS = new AppPrincipal({
  id: "",
  email: "",
  name: "",
  provider: "",
  roles: [],
  permissions: [],
});

/**
 * Resolves the session principal from either the `session` httpOnly cookie
 * issued at the end of the OAuth login flow or a `Bearer` token carrying
 * the same signed payload (handy for curl/API clients).
 */
@provide(SessionAuthProvider)
export class SessionAuthProvider implements AuthProvider {
  private readonly secret =
    process.env.SESSION_SECRET ?? "dev-secret-change-me-min-32-chars-long";

  async getUser(req: Request, _res: Response, _next: NextFunction) {
    const token = this.extractToken(req);
    if (!token) {
      return ANONYMOUS;
    }
    const claims = verifySessionToken<Partial<UserDetails>>(token, {
      secret: this.secret,
    });
    if (!claims?.id) {
      return ANONYMOUS;
    }
    return new AppPrincipal({
      id: claims.id,
      email: claims.email ?? "",
      name: claims.name ?? "",
      provider: claims.provider ?? "",
      roles: claims.roles ?? ["user"],
      permissions: claims.permissions ?? [],
    });
  }

  private extractToken(req: Request): string | null {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      return header.slice(7);
    }
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) {
      return null;
    }
    for (const pair of cookieHeader.split(";")) {
      const [name, ...rest] = pair.trim().split("=");
      if (name === "session") {
        return decodeURIComponent(rest.join("="));
      }
    }
    return null;
  }
}
