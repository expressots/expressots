import { z } from "zod";

/** What a job holds. A property the schema does not list is dropped. */
export const EmailJobSchema = z.object({
    to: z.email(),
    // One line: a line break could add a header to the email.
    subject: z.string().regex(/^[^\r\n]+$/, "Write one line of text"),
    body: z.string().optional(),
});
export type EmailJobDTO = z.infer<typeof EmailJobSchema>;
