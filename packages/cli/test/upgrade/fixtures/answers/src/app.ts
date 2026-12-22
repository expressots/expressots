import { AppExpress, setupEventSystemForExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AuditController } from "./audit.controller";
import { CartController } from "./cart.controller";
import { FailController } from "./fail.controller";
import { PageController } from "./page.controller";
import { SecondHandler } from "./placed";

const ORIGIN = "https://app.example.com";

/** The shop. */
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        // What a caller sees
        CreateModule([PageController, CartController, FailController]),
        CreateModule([AuditController, SecondHandler]),
    ]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.parse({ json: { limit: "2kb" }, urlencoded: false });
        this.Middleware.security({ headers: "helmet", cors: { origin: ORIGIN } });
        this.Middleware.compress();
        setupEventSystemForExpress(this.container.Container);
    }
}
