import { GuardResult } from "./guard.interface.js";

/**
 * Read what a guard returned.
 *
 * A `GuardResult` made by another copy of this package (an application can
 * load both its CJS and its ES module build) is not an `instanceof` this
 * one's. Its `allowed` decides, not the fact that an object is truthy.
 *
 * @param result - What `canActivate()` resolved to.
 * @internal
 */
export function toGuardResult(result: unknown): GuardResult {
  if (result instanceof GuardResult) return result;
  if (typeof result === "object" && result !== null && "allowed" in result) {
    const other = result as GuardResult;
    return other.allowed === true
      ? GuardResult.allow()
      : GuardResult.deny(other.error);
  }
  return result ? GuardResult.allow() : GuardResult.deny();
}
