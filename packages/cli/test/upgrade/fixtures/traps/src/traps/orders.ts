import { controller, Get, Post } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

@controller("/orders")
export class OrderController {
    @Get("/")
    all() {
        return { from: "all" };
    }

    @Get("/:id")
    one() {
        return { from: "one" };
    }

    @Post("/")
    create() {
        return { from: "create" };
    }

    @Get("/:id/history")
    @RequireAuthentication()
    history() {
        return { from: "history" };
    }
}

export const OrderModule = CreateModule([OrderController]);
