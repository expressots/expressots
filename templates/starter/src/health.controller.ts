import { GET, controller } from "@expressots/core";

@controller("/health")
export class HealthController {
    // Open to every caller, though createApp() denies by default.
    @GET("/", { public: true })
    check(): { status: string } {
        return { status: "ok" };
    }
}
