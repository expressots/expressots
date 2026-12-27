import { EventEmitter, inject, provideSingleton } from "@expressots/core/next";
import type { CreateUserRequestDTO } from "./user.dto";
import { UserCreated } from "./user-created.event";
import { UserRepository, type User } from "./user.repository";

/** A use case, because it does more than one thing: it stores, then publishes. */
@provideSingleton()
export class CreateUserUseCase {
    private readonly users = inject(UserRepository);
    private readonly events = inject(EventEmitter);

    async execute(payload: CreateUserRequestDTO, by: string): Promise<User> {
        const user = this.users.add(payload);
        // The handlers run after the response: the caller does not wait.
        await this.events.emit(new UserCreated(user.id, user.name, by), {
            defer: true,
        });
        return user;
    }
}
