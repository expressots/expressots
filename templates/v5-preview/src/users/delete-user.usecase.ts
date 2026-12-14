import {
    AppError,
    StatusCode,
    inject,
    provideSingleton,
} from "@expressots/core/next";
import { UserRepository } from "./user.repository";

@provideSingleton()
export class DeleteUserUseCase {
    private readonly users = inject(UserRepository);

    execute(id: number): void {
        if (!this.users.remove(id))
            throw new AppError(`No user has id ${id}`, StatusCode.NotFound);
    }
}
