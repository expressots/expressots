import { z } from "zod";

/** `/users/:id`. Any other id is a 400, and never reaches the repository. */
export const UserParamsSchema = z.object({ id: z.uuid() });
export type UserParamsDTO = z.infer<typeof UserParamsSchema>;

/** What a caller may set. Properties the schema does not list are removed. */
export const UserBodySchema = z.object({
    email: z.email().max(255),
    // No control characters: PostgreSQL refuses a NUL in a text.
    name: z
        .string()
        .max(120)
        .regex(/^\P{Cc}+$/u),
});
export type UserBodyDTO = z.infer<typeof UserBodySchema>;
