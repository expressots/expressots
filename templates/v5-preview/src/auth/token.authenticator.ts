import {
    provideSingleton,
    type Authenticator,
    type Identity,
} from "@expressots/core/next";

export interface Account {
    name: string;
}

/**
 * Who is calling, from `Authorization: Bearer <token>`. A demo: replace it
 * with a JWT or session check. It runs only on guarded routes, and returns
 * `undefined` for an anonymous caller.
 */
@provideSingleton()
export class TokenAuthenticator implements Authenticator<Account> {
    authenticate(request: Request): Identity<Account> | undefined {
        const header = request.headers.get("authorization") ?? "";
        if (!header.startsWith("Bearer ")) return undefined;
        const token = header.slice("Bearer ".length);
        if (token === (process.env.ADMIN_TOKEN ?? "admin-token")) {
            return { details: { name: "Ada" }, roles: ["admin", "member"] };
        }
        if (token === (process.env.MEMBER_TOKEN ?? "member-token")) {
            return { details: { name: "Bo" }, roles: ["member"] };
        }
        return undefined;
    }
}
