import { AppError, StatusCode, provideSingleton } from "@expressots/core";
import type { UserBodyDTO } from "./user.dto";

export interface User extends UserBodyDTO {
    id: string;
    createdAt: Date;
    updatedAt: Date;
}

/** Users in a Map, kept once per application: a restart forgets them. */
@provideSingleton()
export class UserRepository {
    private readonly users = new Map<string, User>();

    /** The newest first. */
    list(): User[] {
        return [...this.users.values()].reverse();
    }

    find(id: string): User | undefined {
        return this.users.get(id);
    }

    create(fields: UserBodyDTO): User {
        this.refuseTaken(fields.email);
        const now = new Date();
        const id = crypto.randomUUID();
        const user = { ...fields, id, createdAt: now, updatedAt: now };
        this.users.set(id, user);
        return user;
    }

    update(id: string, fields: UserBodyDTO): User | undefined {
        const user = this.users.get(id);
        if (!user) return undefined;
        this.refuseTaken(fields.email, id);
        const updated = { ...user, ...fields, updatedAt: new Date() };
        this.users.set(id, updated);
        return updated;
    }

    remove(id: string): boolean {
        return this.users.delete(id);
    }

    // Safe only because nothing is awaited between this look and the write.
    // With a database, a unique constraint decides: see 05-database-postgres.
    private refuseTaken(email: string, by?: string): void {
        for (const user of this.users.values())
            if (user.email === email && user.id !== by)
                throw new AppError(
                    "Email already registered",
                    StatusCode.Conflict,
                );
    }
}
