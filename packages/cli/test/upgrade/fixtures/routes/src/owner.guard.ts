import {
    Guard,
    type GuardContext,
    GuardResult,
    type IGuard,
    type Principal,
    provide,
} from "@expressots/core";
import type { Account } from "./header-auth.provider";

/** The caller's own account, or any for an admin. */
@Guard({ priority: 20 })
@provide(OwnerGuard)
export class OwnerGuard implements IGuard {
    async canActivate(context: GuardContext): Promise<GuardResult | boolean> {
        const caller = context.principal as Principal<Account>;
        if (await caller.isInRole("admin")) return GuardResult.allow();
        return caller.details.id === context.route.params.id;
    }
}
