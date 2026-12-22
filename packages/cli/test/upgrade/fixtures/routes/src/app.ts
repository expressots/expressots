import {
    AppExpress,
    setupAuthorizationForExpress,
    setupInterceptorsForExpress,
} from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AdminController } from "./admin.controller";
import { HeaderAuthProvider } from "./header-auth.provider";
import { TimingInterceptor } from "./timing.interceptor";
import { UserController } from "./user.controller";

export const UserModule = CreateModule([UserController]);
export const AdminModule = CreateModule([AdminController]);

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([UserModule, AdminModule]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
        const di = this.container.Container;
        setupInterceptorsForExpress(di, { customInterceptors: [TimingInterceptor] });
        setupAuthorizationForExpress(di, {}, this.Middleware, HeaderAuthProvider);
    }
}
