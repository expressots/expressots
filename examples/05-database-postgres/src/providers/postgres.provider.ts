import {
    inject,
    provideSingleton,
    type Bootstrap,
    type Shutdown,
} from "@expressots/core";
import { Pool } from "pg";
import { ENV } from "../env";

@provideSingleton()
export class PostgresProvider implements Bootstrap, Shutdown {
    private readonly env = inject(ENV);
    // Connects at the first query, not here.
    private readonly pool = new Pool({
        host: this.env.DB_HOST,
        port: this.env.DB_PORT,
        database: this.env.DB_NAME,
        user: this.env.DB_USER,
        password: this.env.DB_PASSWORD,
        max: 20,
        connectionTimeoutMillis: 2_000,
    });

    async bootstrap(): Promise<void> {
        // Without a listener, a connection that breaks while idle ends the
        // process. The pool replaces it at the next query.
        this.pool.on("error", (error) =>
            console.error(`PostgreSQL connection lost: ${error.message}`),
        );
        try {
            // A real project keeps its tables in migrations.
            await this.query(`
                CREATE TABLE IF NOT EXISTS users (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    email VARCHAR(255) UNIQUE NOT NULL,
                    name VARCHAR(255) NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                )
            `);
        } catch (error) {
            // shutdown() does not run for a bootstrap() that failed.
            await this.pool.end();
            throw error;
        }
    }

    shutdown(): Promise<void> {
        return this.pool.end();
    }

    /** Values go in `params`, as $1, $2, …: never into the text of the SQL. */
    async query<T extends object>(
        sql: string,
        params?: unknown[],
    ): Promise<T[]> {
        const { rows } = await this.pool.query<T>(sql, params);
        return rows;
    }
}
