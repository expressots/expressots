import { type Authenticator, provideSingleton } from "@expressots/core/next";

@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user") ?? request.headers.get("x-session");
        if (!id || id === "mallory") return undefined;
        return { details: { id }, roles: id === "admin" || id === "eve" ? ["admin"] : [] };
    }
}
