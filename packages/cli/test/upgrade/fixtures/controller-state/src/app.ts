import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { CartController } from "./cart.controller";
import { SteadyController } from "./steady.controller";

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        CreateModule([CartController, SteadyController]),
    ]);

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
    }
}
