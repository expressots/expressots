import { Controller, Get } from "@expressots/core/next";

@Controller("/health")
export class HealthController {
    // Open to every caller, though createApp() denies by default.
    @Get("/", { public: true })
    check(): { status: string } {
        return { status: "ok" };
    }
}
