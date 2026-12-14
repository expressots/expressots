import {
    AppError,
    StatusCode,
    inject,
    provideSingleton,
} from "@expressots/core/next";
import type { User } from "./user.entity";
import { UserRepository } from "./user.repository";

@provideSingleton()
export class FindUserUseCase {
    private readonly users = inject(UserRepository);

    execute(id: number): User {
        const user = this.users.find(id);
        if (!user)
            throw new AppError(`No user has id ${id}`, StatusCode.NotFound);
        return user;
    }
}
