import { controller, Get } from "@expressots/adapter-express";
import { UseInterceptors } from "@expressots/core";
import { TimingInterceptor } from "./timing.interceptor";

@controller("/health")
@UseInterceptors(TimingInterceptor)
export class HealthController {
    @Get("/")
    health() {
        return { status: "ok" };
    }
}
