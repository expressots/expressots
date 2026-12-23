import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

@controller("/vault")
export class VaultController {
    @Get("/")
    vault() {
        return { from: "vault" };
    }
}

export const VaultModule = CreateModule([VaultController]);
