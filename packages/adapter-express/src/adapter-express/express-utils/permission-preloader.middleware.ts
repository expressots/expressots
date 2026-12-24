import { Request, Response, NextFunction } from "express";
import { inject } from "@expressots/core";
import { BaseMiddleware } from "./base-middleware.js";
import type { ISecurityContext } from "@expressots/core";
import type { HttpContext } from "./interfaces.js";

/**
 * Meant to preload the permissions of the caller into SecurityContext.
 *
 * It passes every request on without loading anything: it looks for
 * `req.__expressotsHttpContext`, which nothing sets. No guard needs it:
 * `RequirePermissions()` asks the principal's `hasPermission()`.
 *
 * @deprecated It does nothing: remove it. Ask `IPermissionService` with the
 * user's id (and the tenant's), or answer from the principal's
 * `hasPermission()`, loaded in your AuthProvider's `getUser()`.
 */
export class PermissionPreloaderMiddleware extends BaseMiddleware {
  @inject("ISecurityContext")
  private securityContext?: ISecurityContext;

  async handler(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Get HttpContext
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const httpContext = (req as any).__expressotsHttpContext as HttpContext;

      if (!httpContext) {
        return next();
      }

      const principal = httpContext.user;

      // Preload permissions if user is authenticated
      if (principal && (await principal.isAuthenticated())) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const userId = (principal.details as any)?.id as string;
        if (userId && this.securityContext) {
          await this.securityContext.preload(userId);
        }
      }

      next();
    } catch (error) {
      next(error);
    }
  }
}
