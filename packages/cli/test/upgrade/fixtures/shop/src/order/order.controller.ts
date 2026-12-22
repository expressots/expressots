import { controller, Get } from "@expressots/adapter-express";

@controller("/files")
export class OrderController {
    /** Would also catch GET /api/files/export of FileModule. */
    @Get("/:order")
    order() {
        return { orders: [] };
    }
}
