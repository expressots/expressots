import {
    GET,
    controller,
    requireAuth,
    type Principal,
} from "@expressots/core/next";
import type { Account } from "../auth/account.sign-in";

@controller("/me")
export class MeController {
    @GET("/", { guards: [requireAuth<Account>()] })
    me({ principal }: { principal: Principal<Account> }): Account {
        return principal.details;
    }
}
