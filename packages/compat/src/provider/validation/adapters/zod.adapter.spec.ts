import { z } from "zod";
import { ZodValidatorAdapter } from "./zod.adapter";

describe("ZodValidatorAdapter: unknown keys", () => {
  const adapter = new ZodValidatorAdapter();
  // The adapter detects zod schemas structurally at runtime; its parameter
  // type is narrower than zod 4's own types, so the test casts through it.
  const asSchema = (
    schema: unknown,
  ): Parameters<ZodValidatorAdapter["validate"]>[1] =>
    schema as Parameters<ZodValidatorAdapter["validate"]>[1];

  it("names each unknown key in its field", async () => {
    const schema = z.strictObject({ name: z.string() });

    const result = await adapter.validate(
      { name: "Ada", role: "admin", level: 3 },
      asSchema(schema),
    );

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({
        path: "role",
        message: 'Unrecognized key: "role"',
        code: "unrecognized_keys",
      }),
      expect.objectContaining({
        path: "level",
        message: 'Unrecognized key: "level"',
        code: "unrecognized_keys",
      }),
    ]);
  });

  it("gives a nested unknown key its full path", async () => {
    const schema = z.object({ profile: z.strictObject({ email: z.string() }) });

    const result = await adapter.validate(
      { profile: { email: "a@b.c", admin: true } },
      asSchema(schema),
    );

    expect(result.errors).toEqual([
      expect.objectContaining({ path: "profile.admin" }),
    ]);
  });

  it("leaves other issues as they were", async () => {
    const schema = z.strictObject({ name: z.string().min(2) });

    const result = await adapter.validate({ name: "A" }, asSchema(schema));

    expect(result.errors).toEqual([
      expect.objectContaining({ path: "name", code: "too_small" }),
    ]);
  });
});
