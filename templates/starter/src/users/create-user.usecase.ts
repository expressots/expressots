import { EventEmitter, inject, provideSingleton } from "@expressots/core";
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
        // The caller does not wait for a timer or I/O in a handler. What a
        // handler does before that still delays the answer.
        await this.events.emit(new UserCreated(user.id, user.name, by), {
            defer: true,
        });
        return user;
    }
}
