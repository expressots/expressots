import { GET, controller, inject } from "@expressots/core";
import { TermsSchema, type TermsDTO } from "./calculator.dto";
import { CalculatorService } from "./calculator.service";

@controller("/calculator")
export class CalculatorController {
    private readonly calculator = inject(CalculatorService);

    @GET("/add", { query: TermsSchema, public: true })
    add({ query: { a, b } }: { query: TermsDTO }) {
        return { operation: "add", a, b, result: this.calculator.add(a, b) };
    }

    @GET("/multiply", { query: TermsSchema, public: true })
    multiply({ query: { a, b } }: { query: TermsDTO }) {
        const result = this.calculator.multiply(a, b);
        return { operation: "multiply", a, b, result };
    }
}
