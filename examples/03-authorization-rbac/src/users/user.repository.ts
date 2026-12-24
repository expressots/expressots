import { provideSingleton } from "@expressots/core";
import * as bcrypt from "bcryptjs";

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
        // No fallback: without a password of their own there are no demo accounts.
        const demoPassword = process.env.DEMO_PASSWORD;
        if (!demoPassword) return;
        const passwordHash = bcrypt.hashSync(demoPassword, 10);

        const admin: StoredUser = {
            id: "admin1",
            email: "admin@expressots.dev",
            passwordHash,
            roles: ["admin"],
            permissions: ["documents:read", "profile:read"],
        };

        const viewer: StoredUser = {
            id: "u1",
            email: "viewer@expressots.dev",
            passwordHash,
            roles: ["user"],
            permissions: ["profile:read"],
        };

        this.users.set(admin.email, admin);
        this.users.set(viewer.email, viewer);
    }

    findByEmail(email: string): StoredUser | undefined {
        return this.users.get(email);
    }

    findById(id: string): StoredUser | undefined {
        return [...this.users.values()].find((user) => user.id === id);
    }
}
