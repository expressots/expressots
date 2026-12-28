import { AppError, StatusCode, provideSingleton } from "@expressots/core";

@provideSingleton()
export class CalculatorService {
    add(a: number, b: number): number {
        return a + b;
    }

    multiply(a: number, b: number): number {
        return a * b;
    }

    divide(a: number, b: number): number {
        if (b === 0)
            throw new AppError(
                "Division by zero",
                StatusCode.UnprocessableEntity,
            );
        return a / b;
    }
}
