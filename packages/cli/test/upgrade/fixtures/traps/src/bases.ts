import { injectable, RequireRoles } from "@expressots/core";

type Made<T> = new (...args: Array<any>) => T;

@injectable()
export class Plain {
    hello() {
        return "hello";
    }
}

/** A mixin: the guard is on a class it makes. */
export function Guarded<T extends Made<object>>(Base: T) {
    @injectable()
    @RequireRoles("admin")
    class Mixed extends Base {}
    return Mixed;
}

@injectable()
@RequireRoles("admin")
export class Staff {}

export const make = (): Made<object> => Staff;
export const bases = { Staff };
export const Aliased = Staff;
