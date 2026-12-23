import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

@controller("/desk")
export class DeskController {
    @Get("/")
    desk() {
        return { from: "desk" };
    }
}

@controller("/lounge")
export class LoungeController {
    @Get("/")
    lounge() {
        return { from: "lounge" };
    }
}

export const DeskModule = CreateModule([DeskController]);
export const LoungeModule = CreateModule([LoungeController]);
