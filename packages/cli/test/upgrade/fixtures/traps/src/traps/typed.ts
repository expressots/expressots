import { controller, Get, param } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

@controller("/typed")
export class LatestController {
    @Get("/latest")
    latest() {
        return { from: "latest" };
    }
}

/** `latest` is no number, and v4 still gives it to this route. */
@controller("/typed")
export class TypedController {
    @Get("/:id")
    @RequireAuthentication()
    one(@param("id") id: number) {
        return { id };
    }
}

export const TypedModule = CreateModule([LatestController, TypedController]);
