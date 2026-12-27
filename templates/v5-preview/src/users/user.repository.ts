import { provideSingleton } from "@expressots/core/next";

export interface User {
    id: number;
    name: string;
    email: string;
}

/** Users, kept in memory once per application, so they last between requests. */
@provideSingleton()
export class UserRepository {
    private readonly users = new Map<number, User>();
    private nextId = 1;

    list(): User[] {
        return [...this.users.values()];
    }

    find(id: number): User | undefined {
        return this.users.get(id);
    }

    add(fields: Omit<User, "id">): User {
        const user = { id: this.nextId++, ...fields };
        this.users.set(user.id, user);
        return user;
    }

    remove(id: number): boolean {
        return this.users.delete(id);
    }
}
