import {
    inject,
    provideSingleton,
    type Authenticator,
    type Identity,
} from "@expressots/core";
import jwt from "jsonwebtoken";
import { ENV } from "../env";
import { UserRepository, type User } from "../users/user.repository";

/** What a handler knows of the caller: `principal.details`. */
export type Account = Omit<User, "passwordHash">;

/** Signs the tokens, and says who is calling from `Authorization: Bearer <token>`. */
@provideSingleton()
export class JwtAuthenticator implements Authenticator<Account> {
    private readonly secret = inject(ENV).JWT_SECRET;
    private readonly users = inject(UserRepository);

    sign(user: User): string {
        // The audience says what a token is for.
        return jwt.sign({}, this.secret, {
            algorithm: "HS256",
            subject: user.id,
            audience: "access",
            expiresIn: "15m",
        });
    }

    /** `undefined` is an anonymous caller: a guarded route answers 401. */
    authenticate(request: Request): Identity<Account> | undefined {
        const user = this.users.findById(this.subjectOf(request));
        if (!user) return undefined;
        // Read now, not from the token: a change holds at the next request.
        const { id, email, roles, permissions } = user;
        return { details: { id, email, roles, permissions }, roles };
    }

    private subjectOf(request: Request): string | undefined {
        const header = request.headers.get("authorization");
        if (!header?.startsWith("Bearer ")) return undefined;
        try {
            // Refuses a token made for something else, or that names no audience.
            const { sub } = jwt.verify(header.slice(7), this.secret, {
                algorithms: ["HS256"],
                audience: "access",
            }) as jwt.JwtPayload;
            return sub;
        } catch {
            return undefined;
        }
    }
}
