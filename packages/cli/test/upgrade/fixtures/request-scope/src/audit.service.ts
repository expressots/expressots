import { inject, provide } from "@expressots/core";
import { AuditTrail } from "./audit-trail";

/** Keeps nothing itself, but what it injects is made per request. */
@provide(AuditService)
export class AuditService {
    @inject(AuditTrail) private trail: AuditTrail;

    list(): Array<string> {
        return this.trail.entries;
    }

    add(entry: string): void {
        this.trail.entries.push(entry);
    }
}
