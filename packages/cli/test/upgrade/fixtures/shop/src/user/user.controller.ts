import { controller, Get as HttpGet, param, Patch, validatedBody } from "@expressots/adapter-express";
import { AppError, inject, StatusCode } from "@expressots/core";
import { z } from "zod";
import { UserRepository } from "./user.repository";

export const RenameSchema = z.object({ name: z.string().min(1) });

@controller("/users")
export class UserController {
    @inject(UserRepository) private users: UserRepository;

    @HttpGet("/:id")
    find(@param("id") id: string) {
        const user = this.users.find(id);
        if (!user) throw new AppError("No such user", StatusCode.NotFound);
        return user;
    }

    @Patch("/:id")
    rename(@param("id") id: number, @validatedBody(RenameSchema) body: z.infer<typeof RenameSchema>) {
        return { id, name: body.name };
    }
}
