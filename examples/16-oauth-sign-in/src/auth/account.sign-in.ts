import type { Profile, SignInHandler } from "@expressots/auth";
import { inject, provideSingleton, type Identity } from "@expressots/core";
import { UserRepository } from "../users/user.repository";

/** What the session cookie holds: `principal.details` on every request. */
export interface Account {
    userId: string;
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
            // The session cookie has little room, and a provider's name no limit.
            this.users.add(
                profile.id,
                (profile.name || "Anonymous").slice(0, 100),
            );
        return {
            details: { userId: user.id, name: user.name },
            roles: ["member"],
        };
    }
}
