// describe({ schemas: jsonSchemaOf }): each route's schemas as JSON Schema, with a
// mark where one says more than JSON Schema can.

import { z } from "zod";
import {
  GET,
  POST,
  controller,
  createApp,
  createModule,
  jsonSchemaOf,
  type StandardSchema,
} from "./index";

const Params = z.object({ id: z.coerce.number().int().positive() });
const Create = z.object({ name: z.string().min(1) });

@controller("/users")
class UserController {
  @GET("/:id", { params: Params })
  get({ params }: { params: z.infer<typeof Params> }): number {
    return params.id;
  }
  @POST("/", { body: Create })
  create({ body }: { body: z.infer<typeof Create> }): string {
    return body.name;
  }
  @GET("/")
  list(): Array<string> {
    return [];
  }
}

const app = createApp(createModule([UserController]));

/** What `@valibot/to-json-schema` and arktype do, without either. */
const standard = (
  jsonSchema: NonNullable<StandardSchema["~standard"]["jsonSchema"]>["input"],
): StandardSchema => ({
  "~standard": {
    version: 1,
    vendor: "other",
    validate: (value) => ({ value }),
    jsonSchema: { input: jsonSchema },
  },
});

describe("describe({ schemas: jsonSchemaOf })", () => {
  it("adds the JSON Schema of each part a route checks", () => {
    const [get, create, list] = app.describe({ schemas: jsonSchemaOf }).routes;
    expect(get.schemas).toEqual({
      params: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          id: {
            type: "integer",
            exclusiveMinimum: 0,
            maximum: Number.MAX_SAFE_INTEGER,
          },
        },
        required: ["id"],
      },
    });
    expect(create.schemas?.body).toMatchObject({
      properties: { name: { type: "string", minLength: 1 } },
    });
    expect(list.schemas).toEqual({});
  });

  it("changes nothing without the option", () => {
    const plain = app.describe();
    expect(plain.routes.some((route) => "schemas" in route)).toBe(false);
    expect(app.describe({})).toEqual(plain);
    expect(app.describe({ schemas: undefined })).toEqual(plain);
    const { routes, ...rest } = app.describe({ schemas: jsonSchemaOf });
    expect({
      ...rest,
      routes: routes.map(({ schemas: _, ...route }) => route),
    }).toEqual(plain);
  });
});

describe("a schema as JSON Schema", () => {
  const propertiesOf = (schema: StandardSchema): unknown =>
    jsonSchemaOf(schema).properties;

  it("describes what is accepted, not what the handler gets", () => {
    expect(
      propertiesOf(
        z.object({
          size: z.string().transform(Number).pipe(z.number().min(3)),
          page: z.number().default(1),
        }),
      ),
    ).toEqual({
      size: {
        type: "string",
        "x-incomplete": "A transform, and any check after it, is not shown.",
      },
      page: { type: "number", default: 1 },
    });
  });

  it("marks what zod cannot express, where it is, and keeps the rest", () => {
    const schema = jsonSchemaOf(
      z
        .object({
          name: z.string().refine((name) => name !== "root"),
          note: z
            .string()
            .superRefine(() => undefined)
            .optional(),
          born: z.date(),
          price: z.bigint().default(1n),
          plain: z.string(),
        })
        .refine(({ name, plain }) => name !== plain),
    );
    expect(schema["x-incomplete"]).toBe("A custom check is not shown.");
    expect(schema.properties).toEqual({
      name: { type: "string", "x-incomplete": "A custom check is not shown." },
      note: { type: "string", "x-incomplete": "A custom check is not shown." },
      born: { "x-incomplete": "Date cannot be represented in JSON Schema" },
      price: {
        "x-incomplete": "BigInt defaults cannot be represented in JSON Schema",
      },
      plain: { type: "string" },
    });
  });

  it("says when the whole part may be left out", () => {
    expect(jsonSchemaOf(Create)).not.toHaveProperty("x-optional");
    expect(jsonSchemaOf(Create.optional())["x-optional"]).toBe(true);
    expect(jsonSchemaOf(Create.default({ name: "x" }))["x-optional"]).toBe(
      true,
    );
    // Only the whole: a field says it through `required`.
    expect(
      jsonSchemaOf(z.object({ a: z.string().optional() })),
    ).not.toHaveProperty("x-optional");
  });

  it("marks a schema whose library has no JSON Schema, or refuses", () => {
    const none: StandardSchema = {
      "~standard": {
        version: 1,
        vendor: "other",
        validate: (value) => ({ value }),
      },
    };
    expect(jsonSchemaOf(none)).toEqual({
      "x-incomplete": "This other schema has no Standard JSON Schema.",
    });
    const refuses = standard(() => {
      throw new Error('The "check" action cannot be converted.');
    });
    expect(jsonSchemaOf(refuses)).toEqual({
      "x-incomplete": 'The "check" action cannot be converted.',
    });
  });

  it("marks what arktype would drop in silence", () => {
    const drops = standard(({ libraryOptions }) => {
      const { predicate } = libraryOptions!.fallback as Record<
        string,
        (context: object) => Record<string, unknown>
      >;
      return predicate({ code: "predicate", base: { type: "string" } });
    });
    expect(jsonSchemaOf(drops)).toEqual({
      type: "string",
      "x-incomplete": "The predicate is not shown.",
    });
  });
});
