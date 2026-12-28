import { z } from "zod";

/** What a job holds. A property the schema does not list is dropped. */
export const EmailJobSchema = z.object({
    to: z.email().max(254),
    // No control characters: a line break could add a header to the email.
    subject: z
        .string()
        .max(200)
        .regex(/^\P{Cc}+$/u, "Write one line of text"),
    body: z.string().max(10_000).optional(),
});
export type EmailJobDTO = z.infer<typeof EmailJobSchema>;
