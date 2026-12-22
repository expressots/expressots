import { provide } from "@expressots/core";

@provide(Clock)
export class Clock {
    now(): number {
        return Date.now();
    }
}
