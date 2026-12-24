import { AppError, inject, provide, StatusCode } from "@expressots/core";
import { Prisma } from "@prisma/client";
import { PrismaProvider } from "../providers/prisma.provider";

// What Prisma throws when a @unique column has the value already.
const UNIQUE_VIOLATION = "P2002";

@provide(UserRepository)
export class UserRepository {
    constructor(
        @inject(PrismaProvider) private readonly prisma: PrismaProvider,
    ) {}

    list() {
        return this.prisma.client.user.findMany({
            orderBy: { createdAt: "desc" },
        });
    }

    findById(id: string) {
        return this.prisma.client.user.findUnique({ where: { id } });
    }

    async create(input: { email: string; name: string }) {
        try {
            return await this.prisma.client.user.create({ data: input });
        } catch (error) {
            // From the insert, not from a look before it: two requests sent
            // together would both find the address free.
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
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
