import type { IGuard, GuardContext, GuardClass } from "../guard.interface.js";
import { GuardResult } from "../guard.interface.js";
import { toGuardResult } from "../to-guard-result.js";

/**
 * Guard that executes conditionally (integrates with existing when/unless pattern)
 *
 * @example
 * ```typescript
 * @controller("/api/admin")
 * @UseGuards(
 *   whenGuard(
 *     (ctx) => ctx.request.method === "POST",
 *     RequireRole("super-admin")
 *   ),
 *   RequireRole("admin")
 * )
 * export class AdminController {
 *   @Get("/")
 *   list() {}
 *
 *   @Post("/")
 *   create() {}
 * }
 * ```
 */
export function whenGuard(
  condition: (context: GuardContext) => boolean | Promise<boolean>,
  guard: IGuard | GuardClass,
): IGuard {
  return {
    async canActivate(context: GuardContext): Promise<GuardResult> {
      const shouldExecute = await condition(context);

      if (!shouldExecute) {
        return GuardResult.allow(); // Skip guard
      }

      const guardInstance =
        typeof guard === "function" ? new (guard as GuardClass)() : guard;

      const result = await guardInstance.canActivate(context);
      return toGuardResult(result);
    },
    priority: 50,
  };
}
