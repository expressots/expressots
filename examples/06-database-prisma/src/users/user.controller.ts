import {
    controller,
    Get,
    param,
    Post,
    validatedBody,
} from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { z } from "zod";
import { UserRepository } from "./user.repository";

/**
 * What POST /api/users accepts. The schema is applied before the handler
 * runs: a body that breaks it is answered with 400 and never reaches the
 * repository. Properties the schema does not list are removed.
 */
export const CreateUserSchema = z.object({
    email: z.email().max(255),
    name: z.string().min(1).max(120),
});

export type CreateUserDto = z.infer<typeof CreateUserSchema>;

@controller("/users")
export class UserController {
    constructor(
        @inject(UserRepository) private readonly users: UserRepository,
    ) {}

    @Get("/")
    list() {
        return this.users.list();
    }

    @Post("/")
    create(@validatedBody(CreateUserSchema) dto: CreateUserDto) {
        return this.users.create(dto);
    }

    @Get("/:id")
    findById(@param("id") id: string) {
        return this.users.findById(id);
    }
}
