import { provideSingleton } from "@expressots/core/next";

export interface AuditEntry {
    event: string;
    detail: string;
    at: string;
}

/** A trail of what happened, in memory: a demo, not a queue. */
@provideSingleton()
export class AuditLogRepository {
    readonly entries: AuditEntry[] = [];

    add(event: string, detail: string): void {
        this.entries.push({ event, detail, at: new Date().toISOString() });
    }
}
