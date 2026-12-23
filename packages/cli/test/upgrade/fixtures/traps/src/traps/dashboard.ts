import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, injectable, RequireAuthentication, RequireRoles } from "@expressots/core";

@injectable()
@RequireRoles("admin")
export abstract class StaffPages {
    @RequireAuthentication()
    audit(): object {
        return {};
    }
}

@injectable()
export abstract class Pages extends StaffPages {}

/** Nothing here says that a base class, and the one above it, keep callers out. */
@controller("/dashboard")
export class DashboardController extends Pages {
    @Get("/")
    all() {
        return { from: "dashboard" };
    }

    @Get("/audit")
    override audit() {
        return { from: "audit" };
    }
}

export const DashboardModule = CreateModule([DashboardController]);
