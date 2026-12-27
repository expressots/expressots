import { inject, onEvent, type EventHandler } from "@expressots/core";
import { MailerProvider } from "../providers/mailer.provider";
import { UserCreatedEvent } from "./user-created.event";

/** Runs for each UserCreatedEvent. Of several handlers, the lowest priority runs first. */
@onEvent(UserCreatedEvent, { priority: 10 })
export class WelcomeEmailHandler implements EventHandler<UserCreatedEvent> {
    private readonly mailer = inject(MailerProvider);

    async handle(event: UserCreatedEvent): Promise<void> {
        await this.mailer.send(event.email, "Welcome!");
    }
}
