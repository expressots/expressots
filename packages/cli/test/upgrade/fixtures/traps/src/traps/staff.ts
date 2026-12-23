import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireRoles } from "@expressots/core";

@controller("/staff")
export class StaffController {
    @Get("/")
    @RequireRoles("admin")
    staff() {
        return { from: "staff" };
    }
}

export const StaffModule = CreateModule([StaffController]);
