import { CalculatorService } from "../../src/calculator/calculator.service";

// A service that injects nothing is a class like any other: no application.
describe("CalculatorService", () => {
    const calculator = new CalculatorService();

    it("adds two numbers", () => {
        expect(calculator.add(2, 3)).toBe(5);
    });

    it("multiplies two numbers", () => {
        expect(calculator.multiply(4, 5)).toBe(20);
    });

    it("refuses to divide by zero", () => {
        expect(calculator.divide(9, 3)).toBe(3);
        expect(() => calculator.divide(9, 0)).toThrow("Division by zero");
    });
});
