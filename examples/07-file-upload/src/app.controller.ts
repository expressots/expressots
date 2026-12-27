import { GET, controller } from "@expressots/core";

@controller("/")
export class AppController {
  @GET("/health")
  health(): { status: string; uptime: number } {
    return { status: "ok", uptime: process.uptime() };
  }
}
