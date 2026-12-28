import { POST, StatusCode, controller, inject } from "@expressots/core";
import { z } from "zod";
import { UserService, type User } from "./user.service";

// Any other body is answered with 400, before an event is emitted.
const CreateUserSchema = z.object({ email: z.email().max(254) });
type CreateUserDTO = z.infer<typeof CreateUserSchema>;

@controller("/users")
export class UserController {
    private readonly users = inject(UserService);

    @POST("/", { body: CreateUserSchema, status: StatusCode.Created })
    create({ body }: { body: CreateUserDTO }): Promise<User> {
        return this.users.create(body.email);
    }
}
