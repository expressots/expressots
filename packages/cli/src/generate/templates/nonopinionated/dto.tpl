{{#zod}}
import { z } from "zod";

/**
 * What the request body may contain. The schema is applied before the
 * handler runs: a body that breaks it is answered with 400, and properties
 * it does not list are removed.
 */
export const {{className}}Request{{schematic}}Schema = z.object({});

export type I{{className}}Request{{schematic}} = z.infer<typeof {{className}}Request{{schematic}}Schema>;
{{/zod}}
{{#yup}}
import * as yup from "yup";

/**
 * What the request body may contain. The schema is applied before the
 * handler runs: a body that breaks it is answered with 400.
 */
export const {{className}}Request{{schematic}}Schema = yup.object({});

export type I{{className}}Request{{schematic}} = yup.InferType<typeof {{className}}Request{{schematic}}Schema>;
{{/yup}}
{{#classValidator}}
/**
 * What the request body may contain. Add properties with class-validator
 * decorators, for example `@IsString() name!: string;`. They are applied
 * before the handler runs: a body that breaks them is answered with 400.
 */
export class {{className}}Request{{schematic}} {}

export type I{{className}}Request{{schematic}} = {{className}}Request{{schematic}};
{{/classValidator}}
{{#noValidator}}
export interface I{{className}}Request{{schematic}} {}
{{/noValidator}}

export interface I{{className}}Response{{schematic}} {}
