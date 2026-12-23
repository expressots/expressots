import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

@controller("/same")
export class OpenController {
    @Get("/:id")
    open() {
        return { from: "open" };
    }
}

@controller("/same")
export class ClosedController {
    @Get("/:key")
    @RequireAuthentication()
    closed() {
        return { from: "closed" };
    }
}

export const SameModule = CreateModule([OpenController, ClosedController]);
