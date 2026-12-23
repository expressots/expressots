import { controller, Get, principal } from "@expressots/adapter-express";
import { CreateModule, type Principal, RequireAuthentication, RequireRoles } from "@expressots/core";

@controller("/admin")
@RequireAuthentication()
export class AdminController {
    @Get("/me")
    me(@principal() user: Principal<{ id: string }>) {
        return { id: user.details.id };
    }

    @Get("/users")
    @RequireRoles("admin")
    users() {
        return { users: 1 };
    }
}

export const AdminModule = CreateModule([AdminController]);
