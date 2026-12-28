import { GET, controller, requireAuth, type Principal } from "@expressots/core";
import type { Account } from "../auth/account.sign-in";

@controller("/me")
export class MeController {
    @GET("/", { guards: [requireAuth<Account>()] })
    me({ principal }: { principal: Principal<Account> }): Response {
        // Personal: no cache may keep it.
        return Response.json(principal.details, {
            headers: { "cache-control": "no-store" },
        });
    }
}
