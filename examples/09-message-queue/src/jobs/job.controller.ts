import { POST, StatusCode, controller, inject } from "@expressots/core";
import { QueueProvider } from "../providers/queue.provider";
import { EmailJobSchema, type EmailJobDTO } from "./email-job.dto";

@controller("/jobs")
export class JobController {
    private readonly queue = inject(QueueProvider);

    // 202: the job is queued. The caller does not learn how it ends.
    @POST("/email", { body: EmailJobSchema, status: StatusCode.Accepted })
    async enqueueEmail({
        body,
    }: {
        body: EmailJobDTO;
    }): Promise<Record<string, string>> {
        return {
            jobId: await this.queue.enqueueEmail(body),
            queue: "email",
            mode: this.queue.mode,
            status: "queued",
        };
    }
}
