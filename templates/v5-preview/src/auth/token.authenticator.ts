import {
    inject,
    provideSingleton,
    type Authenticator,
    type Identity,
} from "@expressots/core/next";
import { ENV } from "../env";

export interface Account {
    name: string;
}

/** Compares in constant time, with no node:crypto, so it runs on Workers too. */
function sameToken(given: string, expected: string): boolean {
    if (given.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < expected.length; i++) {
        difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return difference === 0;
}

/**
 * Who is calling, from `Authorization: Bearer <token>`. A demo: replace it
 * with a JWT or session check. It runs only on guarded routes, and returns
 * `undefined` for an anonymous caller. The tokens are checked in src/env.ts.
 */
@provideSingleton()
export class TokenAuthenticator implements Authenticator<Account> {
    private readonly env = inject(ENV);

    authenticate(request: Request): Identity<Account> | undefined {
        const header = request.headers.get("authorization") ?? "";
        if (!header.startsWith("Bearer ")) return undefined;
        const token = header.slice("Bearer ".length);
        if (sameToken(token, this.env.ADMIN_TOKEN)) {
            return { details: { name: "Ada" }, roles: ["admin", "member"] };
        }
        if (sameToken(token, this.env.MEMBER_TOKEN)) {
            return { details: { name: "Bo" }, roles: ["member"] };
        }
        return undefined;
    }
}
