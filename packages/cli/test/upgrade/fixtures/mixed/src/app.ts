import {
    AppExpress,
    setupAuthorizationForExpress,
    setupEventSystemForExpress,
    setupInterceptorsForExpress,
} from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AdminModule } from "./admin/admin.module";
import { FileModule } from "./file/file.module";
import { HealthController } from "./health/health.controller";
import { TimingInterceptor } from "./health/timing.interceptor";
import { HeaderAuthProvider } from "./header-auth.provider";
import { FEATURES } from "./features";

const ORIGIN = "https://app.example.com";

/** The shop. */
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        ...FEATURES,
        // For the load balancer
        CreateModule([HealthController]),
        FileModule,
        AdminModule,
    ]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.parse({ json: { limit: "2kb" } });
        this.Middleware.security({ headers: "helmet", cors: { origin: ORIGIN } });
        setupEventSystemForExpress(this.container.Container);
        setupInterceptorsForExpress(this.container.Container, { customInterceptors: [TimingInterceptor] });
        setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, HeaderAuthProvider);
    }
}
