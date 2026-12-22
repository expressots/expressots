import { controller, Get, param, Post, principal } from "@expressots/adapter-express";
import {
    type Principal,
    RequireAuthentication,
    RequireRoles,
    UseGuards,
    UseInterceptors,
} from "@expressots/core";
import type { Account } from "./header-auth.provider";
import { OwnerGuard } from "./owner.guard";
import { TimingInterceptor } from "./timing.interceptor";
import { WeekdayGuard } from "./weekday.guard";

@controller("/admin")
@UseInterceptors(TimingInterceptor)
export class AdminController {
    @Get("/health")
    health() {
        return { ok: true };
    }

    @Get("/me")
    @RequireAuthentication()
    async me(@principal() user: Principal<Account>) {
        return { id: user.details.id, admin: await user.isInRole("admin") };
    }

    @Get("/dashboard")
    @RequireRoles("admin", "owner")
    dashboard() {
        return { message: "Admin dashboard" };
    }

    @Get("/accounts/:id")
    @RequireAuthentication()
    @UseGuards(OwnerGuard)
    account(@param("id") id: string) {
        return { id };
    }

    @Post("/open/:day")
    @UseGuards(WeekdayGuard)
    open(@param("day") day: string) {
        return { day };
    }
}
