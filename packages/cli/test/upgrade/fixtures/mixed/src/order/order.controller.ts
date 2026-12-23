import { controller, Get, param, Post, response } from "@expressots/adapter-express";
import { type IShutdown, inject, provideSingleton } from "@expressots/core";

@provideSingleton(Orders)
export class Orders implements IShutdown {
    all() {
        return [{ order: 1 }];
    }

    shutdown(): void {
        console.log("Orders stopped");
    }
}

/** Blocked: it writes to Express's response. */
@controller("/orders")
export class OrderController {
    @inject(Orders) private orders: Orders;

    @Get("/")
    list(@response() res: { json(value: unknown): void }): void {
        res.json(this.orders.all());
    }

    @Post("/:id")
    pay(@param("id") id: string) {
        return { paid: id };
    }
}
