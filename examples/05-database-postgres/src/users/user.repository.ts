import {
    AppError,
    StatusCode,
    inject,
    provideSingleton,
} from "@expressots/core";
import { DatabaseError } from "pg";
import { PostgresProvider } from "../providers/postgres.provider";
import type { UserBodyDTO } from "./user.dto";

// What PostgreSQL answers when a UNIQUE column has the value already.
const UNIQUE_VIOLATION = "23505";

export interface User extends UserBodyDTO {
    id: string;
    created_at: Date;
}

@provideSingleton()
export class UserRepository {
    private readonly db = inject(PostgresProvider);

    list(): Promise<User[]> {
        return this.db.query<User>(
            "SELECT id, email, name, created_at FROM users ORDER BY created_at DESC LIMIT 100",
        );
    }

    async find(id: string): Promise<User | undefined> {
        const rows = await this.db.query<User>(
            "SELECT id, email, name, created_at FROM users WHERE id = $1",
            [id],
        );
        return rows[0];
    }

    async create({ email, name }: UserBodyDTO): Promise<User> {
        try {
            const rows = await this.db.query<User>(
                "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id, email, name, created_at",
                [email, name],
            );
            return rows[0];
        } catch (error) {
            // From the insert, not from a look before it: two requests sent
            // together would both find the address free.
            if (
                error instanceof DatabaseError &&
                error.code === UNIQUE_VIOLATION
            )
                throw new AppError(
                    "Email already registered",
                    StatusCode.Conflict,
                );
            throw error;
        }
    }
}
