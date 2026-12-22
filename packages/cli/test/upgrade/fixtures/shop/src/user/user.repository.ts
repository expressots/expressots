import { provideSingleton } from "@expressots/core";

@provideSingleton(UserRepository)
export class UserRepository {
    private readonly users = new Map([["u1", { id: "u1", name: "Ada" }]]);

    find(id: string): { id: string; name: string } | undefined {
        return this.users.get(id);
    }
}
