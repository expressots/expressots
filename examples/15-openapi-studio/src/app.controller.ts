import { GET, POST, StatusCode, controller } from "@expressots/core";
import {
    EchoSchema,
    GreetingParamsSchema,
    GreetingQuerySchema,
    type EchoDTO,
    type GreetingParamsDTO,
    type GreetingQueryDTO,
} from "./app.dto";

const HELLO = { en: "Hello", pt: "Olá", de: "Hallo" };

@controller("/")
export class AppController {
    @GET("/", { public: true })
    welcome(): Record<string, string> {
        return {
            message: "OpenAPI and Studio example",
            example: "15-openapi-studio",
            docs: "https://doc.expresso-ts.com/docs/features/openapi",
            studio: "https://doc.expresso-ts.com/docs/studio/overview",
        };
    }

    @GET("/health", { public: true })
    health(): { status: string; uptime: number } {
        return { status: "ok", uptime: process.uptime() };
    }

    @GET("/greetings/:name", {
        public: true,
        params: GreetingParamsSchema,
        query: GreetingQuerySchema,
    })
    greet({
        params,
        query,
    }: {
        params: GreetingParamsDTO;
        query: GreetingQueryDTO;
    }): { greeting: string } {
        return { greeting: `${HELLO[query.language]}, ${params.name}!` };
    }

    @POST("/echo", {
        public: true,
        body: EchoSchema,
        status: StatusCode.Created,
    })
    echo({ body }: { body: EchoDTO }): { echoed: EchoDTO; receivedAt: string } {
        return { echoed: body, receivedAt: new Date().toISOString() };
    }
}
