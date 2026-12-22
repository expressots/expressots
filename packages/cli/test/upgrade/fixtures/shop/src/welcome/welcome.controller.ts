import { controller, Get } from "@expressots/adapter-express";

@controller("/")
export class WelcomeController {
    @Get("/")
    welcome() {
        return { message: "Hello" };
    }
}
