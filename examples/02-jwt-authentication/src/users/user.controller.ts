import { controller, GET, requireAuth, type Principal } from "@expressots/core";
import type { Account } from "../auth/jwt.authenticator";

@controller("/users")
export class UserController {
    // createApp() asks for a caller already: naming the guard types `principal`.
    @GET("/me", { guards: [requireAuth<Account>()] })
    me({ principal }: { principal: Principal<Account> }): Account {
        return principal.details;
    }
}
