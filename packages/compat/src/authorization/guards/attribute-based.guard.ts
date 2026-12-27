import { Guard } from "../guard-decorators.js";
import { injectable } from "../../di/inversify.js";
import type { IGuard, GuardContext } from "../guard.interface.js";
import { GuardResult } from "../guard.interface.js";
import { textOf } from "../../error/problem.js";
import { refuse } from "../refuse.js";

/**
 * What a policy gets. The guard fills the fields named here and no others.
 */
export interface AttributeSet {
  user: {
    /** `principal.details.id`, or `"anonymous"` without one. */
    id: string;
    /** Only ever `admin`, `moderator` and `user`. For another role use `RequireRole()`. */
    roles: Array<string>;
    /** `principal.details.department`. */
    department?: string;
    [key: string]: unknown;
  };
  resource: {
    /** The route's `:id`, else `?id=`, else `""`. No other parameter is read. */
    id: string;
    /** The name of the controller class, such as `"ReportController"`. */
    type: string;
    /**
     * Never filled: always `undefined`.
     * @deprecated Use `RequireResourceOwner("id")`, which asks the principal's `isResourceOwner()`, or compare the owner in the service after it loads the resource.
     */
    owner?: string;
    [key: string]: unknown;
  };
  environment: {
    /** The server's time at the check. `getUTCHours()` is the same in every time zone. */
    time: Date;
    /** Express's `request.ip`, or `"unknown"`. */
    ip: string;
    /** The tenant the request names, not proof that the user belongs to it. */
    tenant?: string;
    [key: string]: unknown;
  };
}

/**
 * Guard that asks a policy about the user, the route and the time of a request.
 * It loads no resource, so a policy cannot compare its owner: see
 * `RequireResourceOwner()`.
 *
 * @example
 * ```typescript
 * import { controller, Get, param } from "@expressots/adapter-express";
 * import { RequireAuth, RequirePolicy, UseGuards } from "@expressots/core";
 *
 * @controller("/reports")
 * export class ReportController {
 *   @Get("/:id")
 *   @UseGuards(
 *     RequireAuth(),
 *     RequirePolicy(({ user, environment }) => {
 *       const hour = environment.time.getUTCHours();
 *       return user.department === "finance" && hour >= 9 && hour < 17;
 *     }),
 *   )
 *   getReport(@param("id") id: string) {
 *     return { id };
 *   }
 * }
 * ```
 * Note: Guards are instantiated dynamically by GuardRegistry, not via DI
 */
@Guard({ priority: 25 })
@injectable()
export class AttributeBasedGuard implements IGuard {
  constructor(
    private policy: (attributes: AttributeSet) => boolean | Promise<boolean>,
  ) {
    if (!policy || typeof policy !== "function") {
      throw new Error("AttributeBasedGuard requires a policy function");
    }
  }

  async canActivate(context: GuardContext): Promise<GuardResult> {
    const userDetails = context.principal.details as
      { id?: string; department?: string } | null | undefined;
    // Get resource ID from route params or query params
    const resourceId = context.route.params.id || context.route.query.id || "";
    const attributes: AttributeSet = {
      user: {
        id: userDetails?.id || "anonymous",
        roles: await this.getUserRoles(context),
        department: userDetails?.department,
      },
      resource: {
        id: String(resourceId),
        type: context.route.controller,
        owner: undefined,
      },
      environment: {
        time: new Date(),
        ip: context.request.ip || "unknown",
        tenant: context.scope.tenant,
      },
    };

    let allowed: boolean;
    try {
      allowed = await this.policy(attributes);
    } catch (error) {
      return refuse(
        context,
        "AttributeBasedGuard",
        `the policy threw: ${textOf(error)}`,
        "error",
      );
    }

    return allowed
      ? GuardResult.allow()
      : refuse(context, "AttributeBasedGuard", "the policy did not allow it");
  }

  private async getUserRoles(context: GuardContext): Promise<Array<string>> {
    // Extract roles from principal
    // This is a simplified implementation - in practice, you'd load from database
    const roles: Array<string> = [];
    for (const role of ["admin", "moderator", "user"]) {
      if (await context.principal.isInRole(role)) {
        roles.push(role);
      }
    }
    return roles;
  }
}

/**
 * Factory function for convenience
 * @param policy - Gets the {@link AttributeSet}; `true` lets the request through
 */
export const RequirePolicy = (
  policy: (attributes: AttributeSet) => boolean | Promise<boolean>,
): AttributeBasedGuard => new AttributeBasedGuard(policy);
