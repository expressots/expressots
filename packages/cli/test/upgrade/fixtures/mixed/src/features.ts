import { type ContainerModule } from "@expressots/core";
import { OrderModule } from "./order/order.module";
import { UserModule } from "./user/user.module";

export const FEATURES: Array<ContainerModule> = [UserModule, OrderModule];
