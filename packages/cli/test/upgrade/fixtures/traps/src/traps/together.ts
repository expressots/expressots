import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

/** In one controller the first method answers, in v4 as in v5. */
@controller("/together")
export class TogetherController {
    @Get("/closed")
    @RequireAuthentication()
    closed() {
        return { from: "closed" };
    }

    @Get("/:name")
    any() {
        return { from: "any" };
    }
}

export const TogetherModule = CreateModule([TogetherController]);
