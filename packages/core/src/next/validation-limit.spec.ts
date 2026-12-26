// A validation answer lists the first 100 errors, whatever was sent.

import { z } from "zod";
import { createApp, createModule, defineController } from "./index";
import { type FieldError, take, validationResponse } from "./schema";
import type { StandardSchema } from "./records";

type Problem = { status: number; detail: string; errors: Array<FieldError> };

const later = <T extends StandardSchema>(schema: T): T =>
  ({
    "~standard": {
      ...schema["~standard"],
      validate: async (value: unknown) => schema["~standard"].validate(value),
    },
  }) as T;

const post = async (
  options: { body?: StandardSchema; query?: StandardSchema },
  body: unknown,
  query = "",
): Promise<Problem> => {
  const app = createApp(
    createModule([
      defineController("/items", {
        routes: (route) => ({ add: route.POST("/", options, () => "ok") }),
      }),
    ]),
  );
  const response = await app.handler(
    new Request(`https://app.test/items${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  expect(response.status).toBe(400);
  return response.json() as Promise<Problem>;
};

const words = (count: number): Array<number> => Array(count).fill(1);
const fields = (count: number, prefix = "k"): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`${prefix}${index}`, "1"]),
  );
const summary = "More than 100 validation errors";

describe("a validation answer", () => {
  const Words = z.array(z.string());

  it("lists every error up to 100, and says how many there are", async () => {
    const two = await post({ body: Words }, words(2));
    expect(two.errors).toHaveLength(2);
    expect(two.detail).toBe("2 validation errors in fields: 0, 1");
    const hundred = await post({ body: Words }, words(100));
    expect(hundred.errors).toHaveLength(100);
    expect(hundred.detail).toBe("100 validation errors in 100 fields");
  });

  it.each([101, 250])(
    "lists the first 100 of %i errors, and says there are more",
    async (count) => {
      const { errors, detail } = await post({ body: Words }, words(count));
      expect(errors.map(({ field }) => field)).toEqual(
        words(100).map((_, index) => String(index)),
      );
      expect(detail).toBe(summary);
    },
  );

  it("counts each unknown key that zod names in one issue", async () => {
    const Strict = z.strictObject({ name: z.string().optional() });
    const { errors, detail } = await post({ body: Strict }, fields(150));
    expect(errors).toHaveLength(100);
    expect(errors[99]).toEqual({
      in: "body",
      field: "k99",
      message: 'Unrecognized key: "k99"',
      code: "unrecognized_keys",
    });
    expect(detail).toBe(summary);
  });

  it.each([
    ["at once", <T extends StandardSchema>(schema: T): T => schema],
    ["later", later],
  ])(
    "shares the 100 between the parts of a request, checked %s",
    async (_, as) => {
      const Strict = z.strictObject({});
      const query = `?${new URLSearchParams(fields(60, "q"))}`;
      const over = await post(
        { body: as(Words), query: as(Strict) },
        words(60),
        query,
      );
      expect(over.errors).toHaveLength(100);
      expect(new Set(over.errors.map((error) => error.in)).size).toBe(2);
      expect(over.detail).toBe(summary);
      const under = await post(
        { body: as(Words), query: as(Strict) },
        words(40),
        query,
      );
      expect(under.errors).toHaveLength(100);
      expect(under.detail).toBe("100 validation errors in 100 fields");
    },
  );

  it("reads no issue past the first one it does not list", () => {
    let read = 0;
    const issues = Array.from({ length: 300 }, (_, index) => ({
      path: [index],
      get message() {
        read++;
        return "wrong";
      },
    }));
    const errors: Array<FieldError> = [];
    take({ issues }, {} as never, "body", errors, []);
    take({ issues }, {} as never, "query", errors, []);
    expect(read).toBe(101);
    expect(validationResponse(errors, "/items").status).toBe(400);
  });
});
