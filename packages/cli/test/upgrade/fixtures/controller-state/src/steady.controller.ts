import { controller, Get } from "@expressots/adapter-express";
import { inject, Logger } from "@expressots/core";
import { Clock } from "./clock";

@controller("/steady")
export class SteadyController {
    private readonly secret = process.env.SECRET ?? "dev";
    private readonly logger = new Logger().withContext("SteadyController");
    @inject(Clock) private clock: Clock;

    constructor(@inject(Clock) private readonly other: Clock) {}

    @Get("/")
    now() {
        this.logger.info(this.secret);
        return { now: this.clock.now(), same: this.other.now() };
    }
}
