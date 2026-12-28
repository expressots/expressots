import {
    AppError,
    StatusCode,
    inject,
    provideSingleton,
} from "@expressots/core";
import { Prisma, type User } from "@prisma/client";
import { PrismaProvider } from "../providers/prisma.provider";
import type { UserBodyDTO } from "./user.dto";

export type { User };

// What Prisma throws when a @unique column has the value already.
const UNIQUE_VIOLATION = "P2002";

@provideSingleton()
export class UserRepository {
    private readonly users = inject(PrismaProvider).client.user;

    list(): Promise<User[]> {
        return this.users.findMany({
            orderBy: { createdAt: "desc" },
            take: 100,
        });
    }

    find(id: string): Promise<User | null> {
        return this.users.findUnique({ where: { id } });
    }

    async create(data: UserBodyDTO): Promise<User> {
        try {
            return await this.users.create({ data });
        } catch (error) {
            // From the insert, not from a look before it: two requests sent
            // together would both find the address free.
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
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
