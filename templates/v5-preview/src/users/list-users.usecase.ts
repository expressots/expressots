import { inject, provideSingleton } from "@expressots/core/next";
import type { User } from "./user.entity";
import { UserRepository } from "./user.repository";

@provideSingleton()
export class ListUsersUseCase {
    private readonly users = inject(UserRepository);

    execute(): User[] {
        return this.users.list();
    }
}
