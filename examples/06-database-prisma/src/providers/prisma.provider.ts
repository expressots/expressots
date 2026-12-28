import {
    inject,
    provideSingleton,
    type Bootstrap,
    type Shutdown,
} from "@expressots/core";
import { PrismaClient } from "@prisma/client";
import { ENV } from "../env";

@provideSingleton()
export class PrismaProvider implements Bootstrap, Shutdown {
    readonly client = new PrismaClient({
        datasourceUrl: inject(ENV).DATABASE_URL,
    });

    // Prisma would connect at the first query. Here, a database that is down
    // stops the start.
    bootstrap(): Promise<void> {
        return this.client.$connect();
    }

    shutdown(): Promise<void> {
        return this.client.$disconnect();
    }
}
