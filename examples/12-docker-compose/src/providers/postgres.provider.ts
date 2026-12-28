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
    readonly pool = new Pool({
        host: this.env.DB_HOST,
        port: this.env.DB_PORT,
        database: this.env.DB_NAME,
        user: this.env.DB_USER,
        password: this.env.DB_PASSWORD,
        // A database that hangs is an error too.
        connectionTimeoutMillis: 2000,
        query_timeout: 2000,
    });

    async bootstrap(): Promise<void> {
        // Without a listener, a lost connection would end the process.
        this.pool.on("error", ({ message }) =>
            console.error("PostgreSQL:", message),
        );
        // It throws when the database is not there: the start stops.
        await this.pool.query("SELECT 1");
    }

    shutdown(): Promise<void> {
        return this.pool.end();
    }

    ping(): Promise<boolean> {
        return this.pool.query("SELECT 1").then(
            () => true,
            () => false,
        );
    }
}
