import { AppError, provideSingleton, StatusCode } from "@expressots/core";
import * as bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

export interface StoredUser {
    id: string;
    email: string;
    passwordHash: string;
    roles: Array<string>;
    permissions: Array<string>;
}

@provideSingleton(UserRepository)
export class UserRepository {
    private readonly users = new Map<string, StoredUser>();

    constructor() {
        // No fallback: without a password of its own there is no demo account.
        const demoPassword = process.env.DEMO_PASSWORD;
        if (!demoPassword) return;

        const seed: StoredUser = {
            id: "u1",
            email: "demo@expressots.dev",
            passwordHash: bcrypt.hashSync(demoPassword, 10),
            roles: ["user"],
            permissions: ["profile:read"],
        };
        this.users.set(seed.email, seed);
    }

    findByEmail(email: string): StoredUser | undefined {
        return this.users.get(email);
    }

    findById(id: string): StoredUser | undefined {
        return [...this.users.values()].find((user) => user.id === id);
    }

    async create(input: {
        email: string;
        password: string;
        roles?: Array<string>;
        permissions?: Array<string>;
    }): Promise<StoredUser> {
        // Before the check, so that nothing waits between the check and set().
        const passwordHash = await bcrypt.hash(input.password, 10);
        if (this.users.has(input.email)) {
            throw new AppError("Email already registered", StatusCode.Conflict);
        }

        const user: StoredUser = {
            id: randomUUID(),
            email: input.email,
            passwordHash,
            roles: input.roles ?? ["user"],
            permissions: input.permissions ?? ["profile:read"],
        };

        this.users.set(user.email, user);
        return user;
    }
}
