import { describe, it, expect } from "vitest";
import { generateDto } from "./generate-dto.js";
import type { DtoField } from "../types/index.js";

describe("generateDto", () => {
  it("generates a PascalCase class and kebab-case file path", () => {
    const result = generateDto({
      name: "user-profile",
      fields: [{ name: "displayName", type: "string" }],
    });

    expect(result.files).toHaveLength(1);
    expect(result.files[0].path).toBe("src/dtos/user-profile.dto.ts");
    expect(result.files[0].action).toBe("create");
    expect(result.files[0].content).toContain(
      "export const UserProfileSchema = z.object({",
    );
    expect(result.summary).toBe("Generated UserProfileDTO with 1 fields");
  });

  it("respects a custom output directory", () => {
    const result = generateDto({
      name: "order",
      fields: [{ name: "total", type: "number" }],
      outputDir: "src/modules/orders",
    });

    expect(result.files[0].path).toBe("src/modules/orders/order.dto.ts");
  });

  it("writes the rules of each field", () => {
    const fields: DtoField[] = [
      {
        name: "email",
        type: "string",
        validation: { email: true, minLength: 5, maxLength: 100 },
      },
      {
        name: "age",
        type: "number",
        required: false,
        validation: { min: 0, max: 150 },
      },
      { name: "active", type: "boolean" },
      { name: "title", type: "string" },
      { name: "note", type: "string", required: false },
      { name: "code", type: "string", validation: { pattern: "^a/b$" } },
      { name: "x-id", type: "string" },
    ];
    const content = generateDto({ name: "account", fields }).files[0].content;

    expect(content).toContain("    email: z.email().min(5).max(100),");
    expect(content).toContain(
      "    age: z.number().min(0).max(150).optional(),",
    );
    expect(content).toContain("    active: z.boolean(),");
    // Required, so not empty
    expect(content).toContain("    title: z.string().min(1),");
    expect(content).toContain("    note: z.string().optional(),");
    expect(content).toContain("    code: z.string().min(1).regex(/^a\\/b$/),");
    expect(content).toContain('    "x-id": z.string().min(1),');
    expect(content).toContain(
      "export type AccountDTO = z.infer<typeof AccountSchema>;",
    );
  });

  it("writes an interface when validation is disabled, and says that it checks nothing", () => {
    const { files, nextSteps } = generateDto({
      name: "mixed",
      fields: [
        { name: "value", type: "string" },
        { name: "when", type: "date" },
        { name: "tags", type: "array", required: false },
        { name: "meta", type: "object" },
      ],
      validation: false,
    });

    expect(files[0].content).toBe(`export interface MixedDTO {
    value: string;
    when: Date;
    tags?: Array<unknown>;
    meta: Record<string, unknown>;
}
`);
    expect(nextSteps![0].text).toContain("checks nothing at runtime");
  });

  it("refuses a type and a pattern that do not exist", () => {
    const dto = (field: object) => () =>
      generateDto({
        name: "x",
        fields: [{ name: "a", type: "string", ...field } as DtoField],
      });

    expect(dto({ type: "bigint" })).toThrow('unknown type "bigint"');
    expect(dto({ validation: { pattern: "(" } })).toThrow(
      "Invalid regular expression",
    );
  });
});
