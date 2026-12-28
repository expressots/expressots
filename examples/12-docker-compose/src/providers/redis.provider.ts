import {
    inject,
    provideSingleton,
    type Bootstrap,
    type Shutdown,
} from "@expressots/core";
import { Redis } from "ioredis";
import { ENV } from "../env";

@provideSingleton()
export class RedisProvider implements Bootstrap, Shutdown {
    readonly client = new Redis(inject(ENV).REDIS_URL, {
        lazyConnect: true,
        // While Redis is gone a command fails at once, and is not queued.
        enableOfflineQueue: false,
        commandTimeout: 2000,
        // How long a lost connection may hold the process at the stop.
        disconnectTimeout: 500,
    });

    async bootstrap(): Promise<void> {
        this.client.on("error", ({ message }) =>
            console.error("Redis:", message),
        );
        try {
            await this.client.connect();
        } catch (error) {
            this.client.disconnect(); // or it goes on trying
            throw error;
        }
    }

    shutdown(): void {
        this.client.disconnect();
    }

    ping(): Promise<boolean> {
        return this.client.ping().then(
            () => true,
            () => false,
        );
    }
}
