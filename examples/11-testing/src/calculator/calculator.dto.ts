import { z } from "zod";

// A query is text. Only digits with a sign and a point become a number:
// z.coerce.number() alone would take an empty `a=` for 0.
const Term = z
    .string()
    .regex(/^-?\d{1,15}(\.\d{1,15})?$/)
    .transform(Number);

/** `?a=2&b=3` */
export const TermsSchema = z.object({ a: Term, b: Term });
export type TermsDTO = z.infer<typeof TermsSchema>;

const Operand = z.number().min(-1e15).max(1e15);

/** What `POST /history` accepts. A field it does not list is refused. */
export const CalculationSchema = z.strictObject({
    operation: z.enum(["add", "multiply", "divide"]),
    a: Operand,
    b: Operand,
});
export type CalculationDTO = z.infer<typeof CalculationSchema>;
