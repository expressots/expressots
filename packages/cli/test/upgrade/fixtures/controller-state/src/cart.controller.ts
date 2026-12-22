import { controller, Get } from "@expressots/adapter-express";

@controller("/cart")
export class CartController {
    // Freezing the controller does not freeze the array.
    private readonly items: Array<string> = [];
    private count = 0;

    @Get("/")
    list() {
        this.items.push("apple");
        this.count++;
        return { items: this.items, count: this.count };
    }
}
