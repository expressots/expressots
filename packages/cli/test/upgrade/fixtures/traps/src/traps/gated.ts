import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

/** Their middleware refuses callers, and with neither 401 nor 403. */
@controller("/hidden")
export class HiddenController {
    @Get("/")
    hidden() {
        return { from: "hidden" };
    }
}

@controller("/moved")
export class MovedController {
    @Get("/")
    moved() {
        return { from: "moved" };
    }
}

@controller("/unpaid")
export class UnpaidController {
    @Get("/")
    unpaid() {
        return { from: "unpaid" };
    }
}

export const GatedModule = CreateModule([HiddenController, MovedController, UnpaidController]);
