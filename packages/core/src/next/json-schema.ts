/**
 * A route's schemas as JSON Schema, for `describe({ schemas: jsonSchemaOf })`: each
 * library's own conversion, asked through Standard JSON Schema
 * (https://standardschema.dev/json-schema), of what the schema accepts.
 */

import type { StandardSchema } from "./records.js";

/**
 * A JSON Schema (draft 2020-12). Where the schema does something JSON
 * Schema cannot say, or could not be converted, that place carries
 * `"x-incomplete"`, which names what is missing there. `"x-optional": true`
 * at the top: the whole part may be left out.
 * @public API
 */
export type JsonSchema = Record<string, unknown>;

/** Add to a place's reasons, each once: a wrapper repeats its inner schema's. */
function mark(json: JsonSchema, reason: string): JsonSchema {
  const said = (json["x-incomplete"] ?? "") as string;
  if (!said.includes(reason)) json["x-incomplete"] = `${said} ${reason}`.trim();
  return json;
}

/** arktype's: the schema without what it could not say, under its name for it. */
const dropped = ({
  base,
  code,
}: {
  base: JsonSchema;
  code: string;
}): JsonSchema => mark({ ...base }, `The ${code} is not shown.`);

/** The part of a zod schema read here. */
interface ZodNode {
  _zod: {
    optin?: string;
    def: {
      type: string;
      checks?: Array<{ _zod?: { def: { check: string } } }>;
    };
  };
}

/**
 * How each library marks what it cannot say, where it is, instead of
 * refusing the whole schema or leaving it out in silence: zod says nothing
 * of a `refine()`, arktype nothing of a `narrow()` or a `Date`. Each library
 * ignores the others' options. Any other that refuses a schema, as valibot
 * does, has the whole part marked with its message.
 */
const libraryOptions = {
  unrepresentable: ({ message }: { message: string }): JsonSchema =>
    mark({}, message),
  override: ({
    zodSchema,
    jsonSchema,
    path,
  }: {
    zodSchema: ZodNode;
    jsonSchema: JsonSchema;
    path: Array<unknown>;
  }): void => {
    const { def, optin } = zodSchema._zod;
    if (def.checks?.some((item) => item._zod?.def.check === "custom"))
      mark(jsonSchema, "A custom check is not shown.");
    if (def.type === "pipe")
      mark(jsonSchema, "A transform, and any check after it, is not shown.");
    if (path.length === 0 && optin) jsonSchema["x-optional"] = true;
  },
  fallback: {
    date: dropped,
    domain: dropped,
    morph: dropped,
    patternFlags: dropped,
    predicate: dropped,
    proto: dropped,
    symbolKey: dropped,
    unit: dropped,
  },
};

/**
 * Turns a route's schema into JSON Schema: what `describe({ schemas })` takes.
 * @public API
 */
export type SchemaConverter = (schema: StandardSchema) => JsonSchema;

/**
 * What a schema accepts, as JSON Schema. It never throws: what is missing is
 * marked `"x-incomplete"`.
 *
 * @example
 * ```typescript
 * app.describe({ schemas: jsonSchemaOf });
 * ```
 * @public API
 */
export function jsonSchemaOf(schema: StandardSchema): JsonSchema {
  const { jsonSchema, vendor } = schema["~standard"];
  try {
    return jsonSchema
      ? jsonSchema.input({ target: "draft-2020-12", libraryOptions })
      : mark({}, `This ${vendor} schema has no Standard JSON Schema.`);
  } catch (error) {
    return mark({}, (error as Error).message);
  }
}
