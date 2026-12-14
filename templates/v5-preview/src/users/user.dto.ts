import { z } from "zod";

/** `/users/:id`: the id, as a number. */
export const UserParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});
export type UserParamsDTO = z.infer<typeof UserParamsSchema>;

/** What `POST /users` accepts. A property the schema does not list is refused. */
export const CreateUserRequestSchema = z.strictObject({
    name: z.string().min(2),
    email: z.email(),
});
export type CreateUserRequestDTO = z.infer<typeof CreateUserRequestSchema>;
