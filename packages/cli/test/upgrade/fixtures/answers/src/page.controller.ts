import { controller, Delete, Get, Http, param, Post, Put, validatedBody } from "@expressots/adapter-express";
import { AppError, StatusCode } from "@expressots/core";
import { z } from "zod";

const Note = z.object({ text: z.string().min(1) });

@controller("/pages")
export class PageController {
    @Get("/hello")
    hello() {
        return "<h1>Hello</h1>";
    }

    @Get("/env")
    env() {
        return { greeting: process.env.GREETING ?? null };
    }

    /** `any`: what is not there is not known. */
    @Get("/any/:key")
    any(@param("key") key: string): any {
        return ({ known: { value: 1 } } as Record<string, unknown>)[key];
    }

    @Get("/missing")
    missing(): { ok: boolean } {
        throw new AppError("No such page", StatusCode.NotFound);
    }

    @Put("/name")
    name() {
        return { renamed: true };
    }

    @Put("/quiet")
    quiet(): void {}

    @Post("/note")
    note(@validatedBody(Note) note: z.infer<typeof Note>) {
        return { length: note.text.length };
    }

    @Post("/silent")
    @Http(204)
    silent() {
        return { kept: "back" };
    }

    @Put("/silent")
    @Http(StatusCode.NoContent)
    async silentAny(): Promise<any> {
        return { kept: "back" };
    }

    /** Declared to return nothing, and v4 kept back what it does return. */
    @Delete("/silent")
    @Http(204)
    silentVoid(): void {
        const remove: () => void = () => ({ kept: "back" });
        return remove();
    }

    @Post("/later")
    @Http(202)
    later() {
        return { queued: true };
    }
}
