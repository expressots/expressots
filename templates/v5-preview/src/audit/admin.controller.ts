import { Controller, Get, inject } from "@expressots/core/next";
import { Roles } from "../auth/roles";
import { Metrics } from "../common/metrics.service";
import { AuditLog, type AuditEntry } from "./audit.listener";

/** For administrators only: every route under this controller. */
@Controller("/admin", { guards: [Roles.require("admin")] })
export class AdminController {
    private readonly audit = inject(AuditLog);
    private readonly metrics = inject(Metrics);

    @Get("/audit")
    trail(): AuditEntry[] {
        return this.audit.entries;
    }

    @Get("/metrics")
    timings(): ReturnType<Metrics["report"]> {
        return this.metrics.report();
    }
}
