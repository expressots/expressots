import {
    controller,
    Delete,
    Get,
    headers,
    Http,
    param,
    Patch,
    Post,
    Put,
    query,
    validatedBody,
    validatedQuery,
} from "@expressots/adapter-express";
import { AppError, StatusCode } from "@expressots/core";
import { z } from "zod";

const CreateUser = z.object({ name: z.string().min(1) });
const Page = z.object({ page: z.coerce.number().default(1) });

@controller("/users")
export class UserController {
    @Get("/")
    list(@validatedQuery(Page) { page }: z.infer<typeof Page>) {
        return { page };
    }

    // Before /:id, which would take it.
    @Get("/search")
    search(@query("q") q?: string, @query("sort") sort = "name", @headers("X-Tenant") tenant?: string) {
        return { q: q ?? null, sort, tenant: tenant ?? null };
    }

    /** One user. */
    @Get("/:id")
    async get(@param("id") id: number): Promise<{ id: number }> {
        if (id === 0) throw new AppError("No such user", StatusCode.NotFound);
        return { id };
    }

    @Post("/")
    create(@validatedBody(CreateUser) user: z.infer<typeof CreateUser>) {
        return { id: 1, ...user };
    }

    @Post("/:id/import")
    @Http(StatusCode.Accepted) // taken, not done
    import(@param("id") userId: string) {
        return { userId };
    }

    @Put("/:id")
    replace(@param("id") id: string, @validatedBody(CreateUser) body: z.infer<typeof CreateUser>) {
        return { id, name: body.name };
    }

    @Patch("/:id/:on")
    turn(@param("id") id: string, @param("on") on: boolean): { id: string; on: boolean } {
        return { id, on };
    }

    @Delete("/:id")
    remove(@param("id") id: string): void {
        void id;
    }
}
