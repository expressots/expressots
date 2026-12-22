import { controller, Get, principal } from "@expressots/adapter-express";
import { type Principal, RequireAuthentication, RequirePermissions, RequireRoles } from "@expressots/core";

interface UserDetails {
    id: string;
}

@controller("/admin")
export class AdminController {
    @Get("/dashboard")
    @RequireRoles("admin")
    dashboard() {
        return { message: "Admin dashboard" };
    }

    @Get("/me")
    @RequireAuthentication()
    me(@principal() user: Principal<UserDetails>) {
        return user.details;
    }

    @Get("/documents")
    @RequireAuthentication()
    @RequirePermissions("documents:read")
    documents() {
        return { documents: [] };
    }
}
