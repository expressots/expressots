import { EventEmitter, inject, provideSingleton } from "@expressots/core";
import { randomUUID } from "node:crypto";
import { UserCreatedEvent } from "../events/user-created.event";

export interface User {
    id: string;
    email: string;
}

@provideSingleton()
export class UserService {
    private readonly users = new Map<string, User>();
    private readonly events = inject(EventEmitter);

    async create(email: string): Promise<User> {
        const user = { id: randomUUID(), email };
        this.users.set(user.id, user);
        // Resolves when every handler has run, also when one of them failed.
        await this.events.emit(new UserCreatedEvent(user.id, user.email));
        return user;
    }

    findById(id: string): User | undefined {
        return this.users.get(id);
    }
}
