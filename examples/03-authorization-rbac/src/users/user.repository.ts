import { inject, provideSingleton, type Bootstrap } from "@expressots/core";
import bcrypt from "bcryptjs";
import type { Permission } from "../auth/access";
import { ENV } from "../env";

export interface User {
    id: string;
    email: string;
    passwordHash: string;
    roles: string[];
    permissions: Permission[];
}

/** Users, in memory: put a database here. */
@provideSingleton()
export class UserRepository implements Bootstrap {
    private readonly env = inject(ENV);
    private readonly users: User[] = [];

    /** Runs before the first request. */
    async bootstrap(): Promise<void> {
        // No fallback: without a password of their own there are no demo accounts.
        const { DEMO_PASSWORD } = this.env;
        if (!DEMO_PASSWORD) return;
        const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
        this.users.push(
            {
                id: "admin1",
                email: "admin@expressots.dev",
                passwordHash,
                roles: ["admin"],
                permissions: ["documents:read", "profile:read"],
            },
            {
                id: "u1",
                email: "viewer@expressots.dev",
                passwordHash,
                roles: ["user"],
                permissions: ["profile:read"],
            },
        );
    }

    findByEmail(email: string): User | undefined {
        return this.users.find((user) => user.email === email);
    }

    findById(id: string | undefined): User | undefined {
        return this.users.find((user) => user.id === id);
    }
}
