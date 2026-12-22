import { type ContainerModule, CreateModule } from "@expressots/core";
import { OrderController } from "./order.controller";

export const OrderModule: ContainerModule = CreateModule([OrderController]);
