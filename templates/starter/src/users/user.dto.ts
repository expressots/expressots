import { z } from "zod";

/** `/users/:id`: the id, as a number. */
export const UserParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});

/** What `POST /users` accepts. A property the schema does not list is refused. */
export const CreateUserRequestSchema = z.strictObject({
    name: z.string().min(2).max(100),
    email: z.email().max(254),
});
export type CreateUserRequestDTO = z.infer<typeof CreateUserRequestSchema>;
