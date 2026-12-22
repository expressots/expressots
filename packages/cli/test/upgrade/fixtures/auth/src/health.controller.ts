import { controller, Get } from "@expressots/adapter-express";

@controller("/health")
export class HealthController {
    @Get("/")
    health() {
        return { status: "ok" };
    }
}
