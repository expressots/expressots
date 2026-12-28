import { createModule } from "@expressots/core";
import { HomeController } from "./home.controller";

export const AppModule = createModule([HomeController]);
