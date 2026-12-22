import {
    provideSingleton,
    type Authenticator,
    type Bootstrap,
    type Identity,
} from "@expressots/core/next";

export interface Account {
    name: string;
}

/** A token from the environment; without a safe one the application does not start. */
function readToken(name: "ADMIN_TOKEN" | "MEMBER_TOKEN"): string {
    const token = process.env[name] ?? "";
    if (new TextEncoder().encode(token).length < 32) {
        throw new Error(
            `Set ${name} to a random value of at least 32 bytes, e.g. \`openssl rand -hex 32\``,
        );
    }
    return token;
}

/** Compares in constant time, with no node:crypto, so it runs on Workers too. */
function sameToken(given: string, expected: string | undefined): boolean {
    if (expected === undefined || given.length !== expected.length)
        return false;
    let difference = 0;
    for (let i = 0; i < expected.length; i++) {
        difference |= given.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return difference === 0;
}

/**
 * Who is calling, from `Authorization: Bearer <token>`. A demo: replace it
 * with a JWT or session check. It runs only on guarded routes, and returns
 * `undefined` for an anonymous caller.
 */
@provideSingleton()
export class TokenAuthenticator implements Authenticator<Account>, Bootstrap {
    private adminToken?: string;
    private memberToken?: string;

    /** Runs once, before the application listens. */
    bootstrap(): void {
        this.adminToken = readToken("ADMIN_TOKEN");
        this.memberToken = readToken("MEMBER_TOKEN");
    }

    authenticate(request: Request): Identity<Account> | undefined {
        const header = request.headers.get("authorization") ?? "";
        if (!header.startsWith("Bearer ")) return undefined;
        const token = header.slice("Bearer ".length);
        if (sameToken(token, this.adminToken)) {
            return { details: { name: "Ada" }, roles: ["admin", "member"] };
        }
        if (sameToken(token, this.memberToken)) {
            return { details: { name: "Bo" }, roles: ["member"] };
        }
        return undefined;
    }
}
