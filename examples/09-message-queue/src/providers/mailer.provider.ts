import { provideSingleton } from "@expressots/core";
import type { EmailJobDTO } from "../jobs/email-job.dto";

/** A demo: it writes to the log. Call your mail service here. */
@provideSingleton()
export class MailerProvider {
    async send({ to, subject }: EmailJobDTO): Promise<void> {
        console.info(`Email to ${to}: ${subject}`);
    }
}
