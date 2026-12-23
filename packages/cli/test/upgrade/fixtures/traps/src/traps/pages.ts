import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, RequireAuthentication } from "@expressots/core";

@controller("/pages")
export class PageController {
    @Get("/:slug")
    page() {
        return { from: "page" };
    }
}

@controller("/pages/drafts")
export class DraftController {
    @Get("/")
    @RequireAuthentication()
    drafts() {
        return { from: "drafts" };
    }
}

export const PageModule = CreateModule([PageController, DraftController]);
