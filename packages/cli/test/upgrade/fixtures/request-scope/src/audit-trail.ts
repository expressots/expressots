import { provide } from "@expressots/core";

@provide(AuditTrail)
export class AuditTrail {
    readonly entries: Array<string> = [];
}
