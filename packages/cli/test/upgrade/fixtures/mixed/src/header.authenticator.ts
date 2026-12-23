import { type Authenticator, provideSingleton } from "@expressots/core/next";
import type { Account } from "./header-auth.provider";

@provideSingleton()
export class HeaderAuthenticator implements Authenticator<Account> {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: id === "admin" ? ["admin"] : [] } : undefined;
    }
}
