import { AppExpress, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { AppContainer } from "@expressots/core";
import { HeaderAuthProvider } from "./header-auth.provider";
import { deskKey, hidden, lounge, moved, stamp, unpaid, vault, workspace } from "./middleware";
import { AccountModule } from "./traps/account";
import { AgreedModule } from "./traps/agreed";
import { AliasedModule, CastModule, ChosenModule, MadeModule } from "./traps/bases";
import { MixinModule, PackagedModule, PickedModule } from "./traps/bases";
import { DashboardModule } from "./traps/dashboard";
import { DeskModule, LoungeModule } from "./traps/two-ways";
import { DoorModule } from "./traps/door";
import { GatedModule } from "./traps/gated";
import { DecidedModule, LockedModule } from "./traps/helped";
import { OrderModule } from "./traps/orders";
import { PageModule } from "./traps/pages";
import { TurnoverModule } from "./traps/turnover";
import { ReportModule } from "./traps/reports";
import { SameModule } from "./traps/same";
import { SecretModule } from "./traps/secret";
import { StaffModule } from "./traps/staff";
import { StampedModule } from "./traps/stamped";
import { TogetherModule } from "./traps/together";
import { TwinModule } from "./traps/twin";
import { TypedModule } from "./traps/typed";
import { VaultModule } from "./traps/vault";

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        AccountModule,
        AgreedModule,
        AliasedModule,
        CastModule,
        ChosenModule,
        DashboardModule,
        DecidedModule,
        DeskModule,
        DoorModule,
        GatedModule,
        LockedModule,
        LoungeModule,
        MadeModule,
        MixinModule,
        OrderModule,
        PackagedModule,
        PageModule,
        PickedModule,
        TurnoverModule,
        ReportModule,
        SameModule,
        SecretModule,
        StaffModule,
        StampedModule,
        TogetherModule,
        TwinModule,
        TypedModule,
        VaultModule,
    ]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
        this.Middleware.add({ path: "/orders", middlewares: [workspace] });
        this.Middleware.add({ path: "/desk", middlewares: [deskKey] });
        this.Middleware.add({ path: "/lounge", middlewares: [lounge] });
        this.Middleware.add({ path: "/stamped", middlewares: [stamp] });
        this.Middleware.add({ path: "/hidden", middlewares: [hidden] });
        this.Middleware.add({ path: "/moved", middlewares: [moved] });
        this.Middleware.add({ path: "/unpaid", middlewares: [unpaid] });
        if (process.env.VAULT !== "open") {
            this.Middleware.add({ path: "/vault", middlewares: [vault] });
        }
        setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, HeaderAuthProvider);
    }
}
