import { z } from "zod";

export const UserParams = z.object({ id: z.coerce.number().int().positive() });
export const CreateUser = z.strictObject({
    name: z.string().min(2),
    email: z.email(),
});

export type CreateUserBody = z.infer<typeof CreateUser>;
