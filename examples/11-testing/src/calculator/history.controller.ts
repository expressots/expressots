import {
    DELETE,
    POST,
    StatusCode,
    controller,
    inject,
    requireAuth,
    requireRoles,
    type Principal,
} from "@expressots/core";
import type { Account } from "../auth/token.authenticator";
import { CalculationSchema, type CalculationDTO } from "./calculator.dto";
import { CalculatorService } from "./calculator.service";
import { HistoryRepository, type Entry } from "./history.repository";

@controller("/history")
export class HistoryController {
    private readonly calculator = inject(CalculatorService);
    private readonly history = inject(HistoryRepository);

    @POST("/", {
        body: CalculationSchema,
        status: StatusCode.Created,
        guards: [requireAuth<Account>()],
    })
    async add({
        body,
        principal,
    }: {
        body: CalculationDTO;
        principal: Principal<Account>;
    }): Promise<Entry> {
        const result = this.calculator[body.operation](body.a, body.b);
        const entry = { ...body, result, by: principal.details.name };
        await this.history.add(entry);
        return entry;
    }

    @DELETE("/", { guards: [requireRoles("admin")] })
    clear(): Promise<void> {
        return this.history.clear();
    }
}
