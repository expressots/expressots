import { GET, controller } from "@expressots/core";

@controller("/")
export class AppController {
  @GET("/")
  welcome(): Record<string, string> {
    return {
      message: "ExpressoTS events example",
      example: "08-events",
      docs: "https://doc.expresso-ts.com/docs/v5-preview/interceptors-events",
    };
  }

  @GET("/health")
  health(): { status: string; uptime: number } {
    return { status: "ok", uptime: process.uptime() };
  }
}
