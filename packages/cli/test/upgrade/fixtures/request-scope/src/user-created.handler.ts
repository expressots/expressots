import { type IEventHandler, inject, OnEvent, provide } from "@expressots/core";
import { AuditService } from "./audit.service";
import { UserCreatedEvent } from "./user-created.event";

@provide(UserCreatedHandler)
@OnEvent(UserCreatedEvent, { priority: 10 })
export class UserCreatedHandler implements IEventHandler<UserCreatedEvent> {
    constructor(@inject(AuditService) private readonly audit: AuditService) {}

    async handle(event: UserCreatedEvent): Promise<void> {
        this.audit.add(event.userId);
    }
}
