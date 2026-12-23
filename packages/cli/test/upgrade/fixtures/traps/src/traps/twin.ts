import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireRoles } from "@expressots/core";

@controller("/twin")
export class ExportController {
    @Get("/export")
    export() {
        return { from: "export" };
    }
}

@controller("/twin")
export class TwinController {
    @Get("/:id")
    @RequireRoles("admin")
    one() {
        return { from: "one" };
    }
}

export const TwinModule = CreateModule([ExportController, TwinController]);
