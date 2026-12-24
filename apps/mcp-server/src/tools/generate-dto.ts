/**
 * DTO Generator Tool
 * Generates a zod schema and the type of what it accepts
 */

import type {
  GenerateDtoOptions,
  GeneratedCode,
  DtoField,
} from "../types/index.js";
import { toKebabCase, toPascalCase } from "./names.js";

const TYPES: Record<DtoField["type"], string> = {
  string: "string",
  number: "number",
  boolean: "boolean",
  date: "Date",
  array: "Array<unknown>",
  object: "Record<string, unknown>",
};

/** The zod schema of a field */
function schemaOf(field: DtoField): string {
  const v = field.validation ?? {};
  const rules: string[] = [];

  switch (field.type) {
    case "string": {
      if (v.email) rules.push("z.email()");
      else if (v.url) rules.push("z.url({ protocol: /^https?$/ })");
      else rules.push("z.string()");
      // A required string is not an empty one.
      const min =
        v.minLength ??
        (field.required === false || v.email || v.url ? undefined : 1);
      if (min !== undefined) rules.push(`min(${Number(min)})`);
      if (v.maxLength !== undefined) rules.push(`max(${Number(v.maxLength)})`);
      if (v.pattern) rules.push(`regex(${new RegExp(v.pattern)})`);
      break;
    }
    case "number":
      rules.push("z.number()");
      if (v.min !== undefined) rules.push(`min(${Number(v.min)})`);
      if (v.max !== undefined) rules.push(`max(${Number(v.max)})`);
      break;
    case "boolean":
      rules.push("z.boolean()");
      break;
    case "date":
      // JSON has no dates: the body carries an ISO 8601 string.
      rules.push(
        "z.iso.datetime({ offset: true })",
        "transform((value) => new Date(value))",
      );
      break;
    case "array":
      rules.push("z.array(z.unknown())");
      break;
    case "object":
      rules.push("z.record(z.string(), z.unknown())");
      break;
    default:
      throw new Error(
        `Field "${field.name}" has the unknown type "${field.type}". Use ${Object.keys(TYPES).join(", ")}.`,
      );
  }

  if (field.required === false) rules.push("optional()");
  return rules.join(".");
}

/** Generate a DTO */
export function generateDto(options: GenerateDtoOptions): GeneratedCode {
  const { name, fields, validation = true, outputDir = "src/dtos" } = options;

  const pascal = toPascalCase(name);
  const key = (field: DtoField): string =>
    /^[A-Za-z_$][\w$]*$/.test(field.name)
      ? field.name
      : JSON.stringify(field.name);

  const content = validation
    ? `import { z } from "zod";

export const ${pascal}Schema = z.object({
${fields.map((field) => `    ${key(field)}: ${schemaOf(field)},`).join("\n")}
});

export type ${pascal}DTO = z.infer<typeof ${pascal}Schema>;
`
    : `export interface ${pascal}DTO {
${fields
  .map(
    (field) =>
      `    ${key(field)}${field.required === false ? "?" : ""}: ${TYPES[field.type]};`,
  )
  .join("\n")}
}
`;

  return {
    files: [
      {
        path: `${outputDir}/${toKebabCase(name)}.dto.ts`,
        content,
        action: "create",
      },
    ],
    summary: `Generated ${pascal}DTO with ${fields.length} fields`,
    nextSteps: validation
      ? [
          {
            text: "Name the schema in the handler. A body that breaks it is answered with 400, and properties it does not list are removed.",
            code: `@Post("/")
create(@validatedBody(${pascal}Schema) data: ${pascal}DTO) {`,
          },
        ]
      : [
          {
            text: `${pascal}DTO is a type and checks nothing at runtime: use it for what you send. For a request body, generate it with validation.`,
          },
        ],
  };
}
