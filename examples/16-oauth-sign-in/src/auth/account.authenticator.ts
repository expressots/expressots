import { inject, provideSingleton, type Identity } from "@expressots/core";
import { UserRepository } from "../users/user.repository";
import type { Account } from "./account.sign-in";
import { auth } from "./auth";

/** Who is calling: the session cookie's account, while its user exists. */
@provideSingleton()
export class AccountAuthenticator extends auth.authenticator {
    private readonly users = inject(UserRepository);

    async authenticate(
        request: Request,
        env: unknown,
    ): Promise<Identity<Account> | undefined> {
        const caller = await super.authenticate(request, env);
        // The cookie alone stays valid after its user is gone.
        return caller && this.users.findById(caller.details.userId)
            ? caller
            : undefined;
    }
}
