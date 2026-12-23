import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

@controller("/agreed")
export class AnyAgreedController {
    @Get("/:name")
    any() {
        return { from: "any" };
    }
}

/** v4 asks it first, since it was imported last, and so does v5, since it is listed first. */
@controller("/agreed")
export class AgreedController {
    @Get("/closed")
    @RequireAuthentication()
    closed() {
        return { from: "closed" };
    }
}

export const AgreedModule = CreateModule([AgreedController, AnyAgreedController]);
