{{#hasSchema}}
import { z } from "zod";

{{/hasSchema}}
{{#hasParams}}
/** `/:id`: the id, as a positive whole number. */
export const {{className}}ParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});

{{/hasParams}}
{{#hasBody}}
/** What the request body may contain. A property the schema does not list is refused with 400. */
export const {{className}}RequestSchema = z.strictObject({});

{{/hasBody}}
{{#hasResponse}}
export interface {{className}}ResponseDTO {
    message: string;
}
{{/hasResponse}}
