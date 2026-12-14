import { EventEmitter, Injectable, inject } from "@expressots/core/next";
import type { CreateUserBody } from "./user.schemas";
import { UserCreated } from "./user.events";

export interface User {
    id: number;
    name: string;
    email: string;
}

/** Users, kept in memory. One instance per application, so they last between requests. */
@Injectable()
export class UserService {
    private readonly events = inject(EventEmitter);
    private readonly users = new Map<number, User>();
    private nextId = 1;

    list(): User[] {
        return [...this.users.values()];
    }

    find(id: number): User | undefined {
        return this.users.get(id);
    }

    async create(input: CreateUserBody, by: string): Promise<User> {
        const user = { id: this.nextId++, ...input };
        this.users.set(user.id, user);
        // The audit runs after the response: the caller does not wait for it.
        await this.events.emit(new UserCreated(user.id, user.name, by), {
            defer: true,
        });
        return user;
    }

    remove(id: number): boolean {
        return this.users.delete(id);
    }
}
