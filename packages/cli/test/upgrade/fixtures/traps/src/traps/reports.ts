import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireRoles } from "@expressots/core";

@controller("/reports")
export class ReportController {
    @Get("/:name")
    @RequireRoles("admin")
    report() {
        return { from: "report" };
    }
}

export const ReportModule = CreateModule([ReportController]);
