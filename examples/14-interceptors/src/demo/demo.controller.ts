import { GET, controller } from "@expressots/core";

@controller("/demo")
export class DemoController {
    @GET("/", { public: true })
    demo(): Record<string, string> {
        // What only the handler knows, it logs itself.
        console.info("The demo payload is on its way");
        return {
            message: "Interceptor demo",
            example: "14-interceptors",
            docs: "https://doc.expresso-ts.com/docs/v5-preview/interceptors-events",
        };
    }
}
