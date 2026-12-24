import { AppError, inject, provide, StatusCode } from "@expressots/core";
import { DatabaseError } from "pg";
import { PostgresProvider } from "../providers/postgres.provider";

// What PostgreSQL answers when a UNIQUE column has the value already.
const UNIQUE_VIOLATION = "23505";

export interface UserRow {
    id: string;
    email: string;
    name: string;
    created_at: Date;
}

@provide(UserRepository)
export class UserRepository {
    constructor(
        @inject(PostgresProvider) private readonly db: PostgresProvider,
    ) {}

    list() {
        return this.db.query<UserRow>(
            "SELECT id, email, name, created_at FROM users ORDER BY created_at DESC",
        );
    }

    async create(input: { email: string; name: string }) {
        try {
            const rows = await this.db.query<UserRow>(
                "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id, email, name, created_at",
                [input.email, input.name],
            );
            return rows[0];
        } catch (error) {
            // From the insert, not from a look before it: two requests sent
            // together would both find the address free.
            if (
                error instanceof DatabaseError &&
                error.code === UNIQUE_VIOLATION
            ) {
                throw new AppError(
                    "Email already registered",
                    StatusCode.Conflict,
                );
            }
            throw error;
        }
    }
}
