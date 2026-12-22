import { AppExpress, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AdminController } from "./admin.controller";
import { HeaderAuthProvider } from "./header-auth.provider";
import { HealthController } from "./health.controller";
import { UserPermissionService } from "./user-permission.service";

export const AdminModule = CreateModule([AdminController, HeaderAuthProvider]);
export const HealthModule = CreateModule([HealthController]);

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([AdminModule, HealthModule]);

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });

        const di = this.container.Container;
        if (!di.isBound("IPermissionService")) {
            di.bind("IPermissionService").to(UserPermissionService as never).inSingletonScope();
        }

        setupAuthorizationForExpress(
            di,
            { enableCaching: true, permissionHierarchy: { admin: ["user"] } },
            this.Middleware,
            HeaderAuthProvider,
        );
    }
}
