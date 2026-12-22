import { controller, Get, Post } from "@expressots/adapter-express";
import { EventEmitter, inject } from "@expressots/core";
import { AuditService } from "./audit.service";
import { UserCreatedEvent } from "./user-created.event";

@controller("/audit")
export class AuditController {
    constructor(
        @inject(AuditService) private readonly audit: AuditService,
        @inject(EventEmitter) private readonly events: EventEmitter,
    ) {}

    @Get("/")
    list() {
        return this.audit.list();
    }

    @Post("/")
    async create() {
        await this.events.emit(new UserCreatedEvent("u1"));
        return { created: true };
    }
}
