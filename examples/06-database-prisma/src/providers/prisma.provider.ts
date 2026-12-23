import { IBootstrap, IShutdown, provideSingleton } from "@expressots/core";
import { PrismaClient } from "@prisma/client";

// Holds the client and does not extend it: the container creates only classes
// whose base class is @injectable() too, and the generated PrismaClient is not.
@provideSingleton(PrismaProvider)
export class PrismaProvider implements IBootstrap, IShutdown {
    readonly client = new PrismaClient();

    bootstrap() {
        return this.client.$connect();
    }

    shutdown() {
        return this.client.$disconnect();
    }
}
