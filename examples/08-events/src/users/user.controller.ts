import { controller, Post, validatedBody } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { z } from "zod";
import { UserService } from "./user.service";

// Any other body is answered with 400, before an event is emitted.
const CreateUserSchema = z.object({ email: z.email() });

type CreateUserDto = z.infer<typeof CreateUserSchema>;

@controller("/users")
export class UserController {
    constructor(@inject(UserService) private readonly users: UserService) {}

    @Post("/")
    async create(@validatedBody(CreateUserSchema) dto: CreateUserDto) {
        return this.users.create(dto.email);
    }
}
