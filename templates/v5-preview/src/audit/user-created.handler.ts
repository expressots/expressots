import { inject, onEvent, type EventHandler } from "@expressots/core/next";
import { UserCreated } from "../users/user-created.event";
import { AuditLogRepository } from "./audit-log.repository";

/** Writes each new user to the audit trail. Listed in AuditModule. */
@onEvent(UserCreated)
export class UserCreatedHandler implements EventHandler<UserCreated> {
    private readonly audit = inject(AuditLogRepository);

    handle(event: UserCreated): void {
        this.audit.add(
            "UserCreated",
            `${event.by} created user ${event.id} (${event.name})`,
        );
    }
}
