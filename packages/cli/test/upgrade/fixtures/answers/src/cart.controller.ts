import { controller, Get } from "@expressots/adapter-express";

@controller("/cart")
export class CartController {
    private readonly items: Array<string> = [];

    @Get("/")
    list() {
        this.items.push("apple");
        return { items: this.items };
    }
}
