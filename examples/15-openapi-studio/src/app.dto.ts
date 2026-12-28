import { z } from "zod";

// The routes check requests with these, and `npm run openapi` writes them
// into the document, descriptions too.

export const GreetingParamsSchema = z.object({
    name: z.string().max(50).describe("Who is greeted."),
});
export type GreetingParamsDTO = z.infer<typeof GreetingParamsSchema>;

export const GreetingQuerySchema = z.object({
    language: z.enum(["en", "pt", "de"]).default("en"),
});
export type GreetingQueryDTO = z.infer<typeof GreetingQuerySchema>;

export const EchoSchema = z.strictObject({
    message: z.string().min(1).max(500),
});
export type EchoDTO = z.infer<typeof EchoSchema>;
