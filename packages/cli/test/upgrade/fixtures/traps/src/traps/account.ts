import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

/** Only isAuthenticated() keeps a locked caller out. */
@controller("/account")
export class AccountController {
    @Get("/")
    @RequireAuthentication()
    account() {
        return { from: "account" };
    }
}

export const AccountModule = CreateModule([AccountController]);
