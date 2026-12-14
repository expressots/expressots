import { Module } from "@expressots/core/next";
import { AdminController } from "./audit/admin.controller";
import { AuditLog } from "./audit/audit.listener";
import { Metrics } from "./common/metrics.service";
import { HealthController } from "./health.controller";
import { UserController } from "./users/user.controller";
import { UserService } from "./users/user.service";

@Module({
    controllers: [HealthController, UserController, AdminController],
    providers: [UserService, AuditLog, Metrics],
})
export class AppModule {}
