import type { Profile, SignInHandler } from "@expressots/auth";
import { inject, provideSingleton, type Identity } from "@expressots/core/next";
import { UserRepository } from "../users/user.repository";

/** What the session cookie holds: `principal.details` on every request. */
export interface Account {
    userId: number;
    name: string;
}

/** After the provider says who it is: find or create the application's user. */
@provideSingleton()
export class AccountSignInHandler implements SignInHandler<Account> {
    private readonly users = inject(UserRepository);

    handle(profile: Profile): Identity<Account> {
        // By profile.id, never by email: an email can move to someone else.
        const user =
            this.users.findByAccount(profile.id) ??
            this.users.add(profile.id, profile.name ?? "Anonymous");
        return {
            details: { userId: user.id, name: user.name },
            roles: ["member"],
        };
    }
}
