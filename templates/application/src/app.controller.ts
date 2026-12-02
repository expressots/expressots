import {
    controller,
    Get,
    Post,
    validatedBody,
} from "@expressots/adapter-express";
import { z } from "zod";

/**
 * What POST /api/echo accepts. The schema is applied before the handler
 * runs: a body that breaks it is answered with 400 and never reaches the
 * handler. Properties the schema does not list are removed.
 */
export const EchoSchema = z.object({
    message: z.string().min(1).max(280),
});

export type Echo = z.infer<typeof EchoSchema>;

@controller("/")
export class AppController {
    @Get("/")
    welcome() {
        return {
            message: "Hello from ExpressoTS v4!",
            docs: "https://doc.expresso-ts.com/",
        };
    }

    @Get("/health")
    health() {
        return {
            status: "ok",
            uptime: process.uptime(),
        };
    }

    @Post("/echo")
    echo(@validatedBody(EchoSchema) payload: Echo) {
        return { message: payload.message };
    }
}
