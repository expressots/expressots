import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, type GuardContext, type IGuard, RequireAuthentication, UseGuards } from "@expressots/core";
import { decide, lock } from "../helpers";

@controller("/locked")
export class LockedController {
    @Get("/")
    locked() {
        return { from: "locked" };
    }
}
lock(LockedController);
export const LockedModule = CreateModule([LockedController]);

@Guard()
export class DecidingGuard implements IGuard {
    async canActivate(context: GuardContext): Promise<boolean> {
        return decide((context.principal?.details as { id?: string } | undefined)?.id === "admin");
    }
}

@controller("/decided")
export class DecidedController {
    @Get("/")
    @RequireAuthentication()
    @UseGuards(DecidingGuard)
    decided() {
        return { from: "decided" };
    }
}
export const DecidedModule = CreateModule([DecidedController]);
