import { GuardResult, RequireRoles } from "@expressots/core";

/** What a class file does not show: it puts a guard on the class it is given. */
export function lock(target: new (...args: Array<any>) => object): void {
    RequireRoles("admin")(target);
}

/** An object either way, and typed as nothing. */
export const decide = (isOk: boolean): any => (isOk ? GuardResult.allow() : GuardResult.deny());
