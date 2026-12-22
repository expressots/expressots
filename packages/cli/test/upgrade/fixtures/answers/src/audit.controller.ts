import { controller, Get, Post } from "@expressots/adapter-express";
import { EventEmitter, inject } from "@expressots/core";
import { Flusher, Trail } from "./audit.providers";
import { Placed } from "./placed";

@controller("/audit")
export class AuditController {
    constructor(
        @inject(Trail) private readonly trail: Trail,
        @inject(Flusher) private readonly flusher: Flusher,
        @inject(EventEmitter) private readonly events: EventEmitter,
    ) {}

    @Get("/")
    list() {
        return { entries: this.trail.add("read"), ready: this.flusher.ready() };
    }

    @Post("/order")
    async order() {
        const placed = new Placed([]);
        await this.events.emit(placed);
        return { ran: placed.ran };
    }
}
