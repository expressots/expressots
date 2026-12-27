import { createModule } from "@expressots/core";
import { AppController } from "./app.controller";
import { CalculatorController } from "./calculator/calculator.controller";
import { HistoryController } from "./calculator/history.controller";
import { ENV, env } from "./env";

export const AppModule = createModule([
    AppController,
    CalculatorController,
    HistoryController,
    { provide: ENV, useValue: env },
]);
