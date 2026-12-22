import { type ContainerModule, CreateModule } from "@expressots/core";
import { WelcomeController } from "./welcome.controller";

export const WelcomeModule: ContainerModule = CreateModule([WelcomeController]);
