import { CreateModule } from "@expressots/core";
import { OrderController, Orders } from "./order.controller";

export const OrderModule = CreateModule([OrderController, Orders]);
