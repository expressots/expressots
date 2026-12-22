import { AppExpress, setupEventSystemForExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AuditController } from "./audit.controller";
import { UserCreatedHandler } from "./user-created.handler";
import { WarmCache } from "./warm-cache";

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        CreateModule([AuditController, UserCreatedHandler, WarmCache]),
    ]);

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
        setupEventSystemForExpress(this.container.Container);
    }
}
