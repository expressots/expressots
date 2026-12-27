import { controller, GET } from "@expressots/core";
import { Roles } from "../auth/access";

// The guard holds for every route of the controller, also for one added later.
@controller("/admin", { guards: [Roles.require("admin")] })
export class AdminController {
    @GET("/dashboard")
    dashboard(): { message: string } {
        return { message: "Admin dashboard" };
    }
}
