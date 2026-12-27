import { provideSingleton } from "@expressots/core";

/** A demo: it writes to the log. Call your mail service here. */
@provideSingleton()
export class MailerProvider {
    async send(to: string, subject: string): Promise<void> {
        console.info(`Email to ${to}: ${subject}`);
    }
}
