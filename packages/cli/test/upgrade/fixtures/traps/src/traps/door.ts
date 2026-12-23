import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, type GuardContext, provideSingleton, UseGuards } from "@expressots/core";
import { IS_SHUT } from "../door";

@Guard()
@provideSingleton(DoorGuard)
export class DoorGuard {
    async canActivate(context: GuardContext): Promise<boolean> {
        return !IS_SHUT || context.route.params.key === "secret";
    }
}

@controller("/door")
export class DoorController {
    @Get("/:key")
    @UseGuards(DoorGuard)
    enter() {
        return { from: "door" };
    }
}

export const DoorModule = CreateModule([DoorController]);
