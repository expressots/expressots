import { provideSingleton } from "@expressots/core/next";
import type { User } from "./user.entity";

/** Users, in memory: a demo. Use a table with a unique index on accountId. */
@provideSingleton()
export class UserRepository {
    private readonly users = new Map<string, User>();

    findByAccount(accountId: string): User | undefined {
        return this.users.get(accountId);
    }

    add(accountId: string, name: string): User {
        const user = { id: this.users.size + 1, accountId, name };
        this.users.set(accountId, user);
        return user;
    }
}
