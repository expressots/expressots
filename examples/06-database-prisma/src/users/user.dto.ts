import { z } from "zod";

/** `/users/:id`. Any other id is a 400, and never reaches the repository. */
export const UserParamsSchema = z.object({ id: z.uuid() });
export type UserParamsDTO = z.infer<typeof UserParamsSchema>;

/** What a caller may set. Properties the schema does not list are removed. */
export const UserBodySchema = z.object({
    // In small letters: Alice@… and alice@… are one account.
    email: z.email().max(255).toLowerCase(),
    // No control characters: PostgreSQL refuses a NUL in a text. No half of a
    // surrogate pair either: it is no character, and UTF-8 cannot store it.
    name: z
        .string()
        .max(120)
        .regex(/^[^\p{Cc}\p{Cs}]+$/u),
});
export type UserBodyDTO = z.infer<typeof UserBodySchema>;
