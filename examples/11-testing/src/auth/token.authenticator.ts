import { timingSafeEqual } from "node:crypto";
import {
    inject,
    provideSingleton,
    type Authenticator,
    type Identity,
} from "@expressots/core";
import { ENV } from "../env";

export interface Account {
    name: string;
}

/** A demo with one caller: who sends `Authorization: Bearer <API_TOKEN>`. */
@provideSingleton()
export class TokenAuthenticator implements Authenticator<Account> {
    private readonly env = inject(ENV);

    authenticate(request: Request): Identity<Account> | undefined {
        const given = Buffer.from(request.headers.get("authorization") ?? "");
        const expected = Buffer.from(`Bearer ${this.env.API_TOKEN}`);
        // In constant time: the answer does not tell how much was right.
        return given.length === expected.length &&
            timingSafeEqual(given, expected)
            ? { details: { name: "Bo" }, roles: ["member"] }
            : undefined;
    }
}
