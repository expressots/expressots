import { Injectable, OnEvent } from "@expressots/core/next";
import { UserCreated } from "../users/user.events";

export interface AuditEntry {
    event: string;
    detail: string;
    at: string;
}

/** Keeps a trail of what happened, from events. In memory: a demo, not a queue. */
@Injectable()
export class AuditLog {
    readonly entries: AuditEntry[] = [];

    @OnEvent(UserCreated)
    userCreated(event: UserCreated): void {
        this.entries.push({
            event: "UserCreated",
            detail: `${event.by} created user ${event.id} (${event.name})`,
            at: new Date().toISOString(),
        });
    }
}
