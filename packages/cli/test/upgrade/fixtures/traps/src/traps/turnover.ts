import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

@controller("/reports")
export class TurnoverController {
    @Get("/turnover")
    turnover() {
        return { from: "turnover" };
    }
}

export const TurnoverModule = CreateModule([TurnoverController]);
