import { GET, controller, inject } from "@expressots/core/next";
import { Roles } from "../auth/roles";
import { MetricsProvider } from "../providers/metrics.provider";
import { AuditLogRepository, type AuditEntry } from "./audit-log.repository";

/** For administrators only: every route under this controller. */
@controller("/admin", { guards: [Roles.require("admin")] })
export class AdminController {
    private readonly audit = inject(AuditLogRepository);
    private readonly metrics = inject(MetricsProvider);

    @GET("/audit")
    trail(): AuditEntry[] {
        return this.audit.entries;
    }

    @GET("/metrics")
    timings(): ReturnType<MetricsProvider["report"]> {
        return this.metrics.report();
    }
}
