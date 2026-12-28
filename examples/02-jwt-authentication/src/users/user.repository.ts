import {
    AppError,
    inject,
    provideSingleton,
    StatusCode,
    type Bootstrap,
} from "@expressots/core";
import { randomUUID } from "node:crypto";
import { hashPassword } from "../auth/password";
import { ENV } from "../env";

export interface User {
    id: string;
    email: string;
    passwordHash: string;
    roles: string[];
    permissions: string[];
}

/** Users, in memory: put a database here. */
@provideSingleton()
export class UserRepository implements Bootstrap {
    private readonly env = inject(ENV);
    private readonly users = new Map<string, User>();

    /** Runs before the first request. */
    async bootstrap(): Promise<void> {
        // No fallback: without a password of its own there is no demo account.
        const { DEMO_PASSWORD } = this.env;
        if (DEMO_PASSWORD)
            await this.create("demo@expressots.dev", DEMO_PASSWORD);
    }

    findByEmail(email: string): User | undefined {
        return this.users.get(email);
    }

    findById(id: string | undefined): User | undefined {
        return [...this.users.values()].find((user) => user.id === id);
    }

    async create(email: string, password: string): Promise<User> {
        // Before the check, so that nothing waits between the check and set().
        const passwordHash = await hashPassword(password);
        if (this.users.has(email))
            throw new AppError("Email already registered", StatusCode.Conflict);
        const user: User = {
            id: randomUUID(),
            email,
            passwordHash,
            roles: ["user"],
            permissions: ["profile:read"],
        };
        this.users.set(email, user);
        return user;
    }
}
