import { z } from "zod";

/**
 * What POST /api/jobs/email accepts. Any other body is answered with 400, and
 * properties the schema does not list are removed before the job is queued.
 */
export const EmailJobSchema = z.object({
    to: z.email(),
    subject: z.string().min(1),
    body: z.string().optional(),
});

export type EmailJobPayload = z.infer<typeof EmailJobSchema>;

export interface EnqueuedJob {
    id: string;
    name: string;
    payload: EmailJobPayload;
    enqueuedAt: Date;
}

export interface ProcessedJob {
    id: string;
    name: string;
    payload: EmailJobPayload;
    processedAt: Date;
}
