import { type GuardContext, GuardResult, type IGuard, provide } from "@expressots/core";

const CLOSED = new Set(["saturday", "sunday"]);

@provide(WeekdayGuard)
export class WeekdayGuard implements IGuard {
    readonly priority = 5;

    canActivate({ route }: GuardContext): Promise<GuardResult> {
        return Promise.resolve(
            CLOSED.has(String(route.params.day)) ? GuardResult.deny() : GuardResult.allow(),
        );
    }
}
