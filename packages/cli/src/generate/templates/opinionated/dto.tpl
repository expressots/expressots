{{#zod}}
import { z } from "zod";

/**
 * What the request body may contain. The schema is applied before the
 * handler runs: a body that breaks it is answered with 400, and properties
 * it does not list are removed.
 */
export const {{className}}RequestSchema = z.object({});

export type I{{className}}RequestDTO = z.infer<typeof {{className}}RequestSchema>;
{{/zod}}
{{#yup}}
import * as yup from "yup";

/**
 * What the request body may contain. The schema is applied before the
 * handler runs: a body that breaks it is answered with 400.
 */
export const {{className}}RequestSchema = yup.object({});

export type I{{className}}RequestDTO = yup.InferType<typeof {{className}}RequestSchema>;
{{/yup}}
{{#classValidator}}
/**
 * What the request body may contain. Add properties with class-validator
 * decorators, for example `@IsString() name!: string;`. They are applied
 * before the handler runs: a body that breaks them is answered with 400.
 */
export class {{className}}RequestDTO {}

export type I{{className}}RequestDTO = {{className}}RequestDTO;
{{/classValidator}}
{{#noValidator}}
export interface I{{className}}RequestDTO {}
{{/noValidator}}

export interface I{{className}}ResponseDTO {}
