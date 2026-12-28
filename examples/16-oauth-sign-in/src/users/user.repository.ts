import { provideSingleton } from "@expressots/core";
import type { User } from "./user.entity";

/** Users, in memory: a demo. Use a table with a unique index on accountId. */
@provideSingleton()
export class UserRepository {
    /** By id. */
    private readonly users = new Map<string, User>();

    findByAccount(accountId: string): User | undefined {
        return [...this.users.values()].find(
            (user) => user.accountId === accountId,
        );
    }

    /** On every request of a signed-in user. */
    findById(id: string): User | undefined {
        return this.users.get(id);
    }

    add(accountId: string, name: string): User {
        // Never a counter: a session cookie outlives a restart, and a number
        // given again would make its owner someone else.
        const user = { id: crypto.randomUUID(), accountId, name };
        this.users.set(user.id, user);
        return user;
    }
}
