import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

/** Its middleware refuses nobody, so it stays open. */
@controller("/stamped")
export class StampedController {
    @Get("/")
    stamped() {
        return { from: "stamped" };
    }
}

export const StampedModule = CreateModule([StampedController]);
