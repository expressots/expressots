import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, combineModules } from "@expressots/core";
import { FileModule } from "./file/file.module";
import { OrderModule } from "./order/order.module";
import { UserModule } from "./user/user.module";
import { WelcomeModule } from "./welcome/welcome.module";

const Features = combineModules(UserModule, OrderModule);

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([Features, FileModule, WelcomeModule]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
    }
}
