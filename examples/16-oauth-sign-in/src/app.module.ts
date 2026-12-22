import { createModule } from "@expressots/core/next";
import { HomeController } from "./home.controller";

export const AppModule = createModule([HomeController]);
