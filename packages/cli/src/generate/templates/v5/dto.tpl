import { z } from "zod";

/** What the request body may contain. A property the schema does not list is refused with 400. */
export const {{className}}RequestSchema = z.strictObject({});
export type {{className}}RequestDTO = z.infer<typeof {{className}}RequestSchema>;

export interface {{className}}ResponseDTO {
    message: string;
}
