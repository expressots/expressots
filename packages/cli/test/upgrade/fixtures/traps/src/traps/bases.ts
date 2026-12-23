import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
import { Staffed } from "staffed";
import { Aliased, bases, Guarded, make, Plain, Staff } from "../bases";

/** Each controller here has its guard from a class that its `extends` does not name. */
const isStrict = true;

@controller("/mixin")
export class MixinController extends Guarded(Plain) {
    @Get("/")
    mixin() {
        return { from: "mixin" };
    }
}
export const MixinModule = CreateModule([MixinController]);

@controller("/made")
export class MadeController extends make() {
    @Get("/")
    made() {
        return { from: "made" };
    }
}
export const MadeModule = CreateModule([MadeController]);

@controller("/picked")
export class PickedController extends bases.Staff {
    @Get("/")
    picked() {
        return { from: "picked" };
    }
}
export const PickedModule = CreateModule([PickedController]);

@controller("/aliased")
export class AliasedController extends Aliased {
    @Get("/")
    aliased() {
        return { from: "aliased" };
    }
}
export const AliasedModule = CreateModule([AliasedController]);

@controller("/cast")
export class CastController extends (Staff as any) {
    @Get("/")
    cast() {
        return { from: "cast" };
    }
}
export const CastModule = CreateModule([CastController]);

@controller("/chosen")
export class ChosenController extends (isStrict ? Staff : Plain) {
    @Get("/")
    chosen() {
        return { from: "chosen" };
    }
}
export const ChosenModule = CreateModule([ChosenController]);

@controller("/packaged")
export class PackagedController extends Staffed {
    @Get("/")
    packaged() {
        return { from: "packaged" };
    }
}
export const PackagedModule = CreateModule([PackagedController]);
