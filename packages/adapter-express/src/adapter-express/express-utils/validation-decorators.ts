/**
 * Validation Decorators
 * @module @expressots/adapter-express
 *
 * Enhanced parameter decorators with validation support.
 * These decorators extend the standard @body, @query, @param, @headers
 * to accept optional schema for automatic validation.
 */

import "reflect-metadata";
import { METADATA_KEY, PARAMETER_TYPE } from "./constants.js";
import { getControllerParameterMetadata } from "./utils.js";
import type { NewableFunction, ParameterMetadata } from "./interfaces.js";
import type { ValidationOptions } from "@expressots/core";

/**
 * Metadata stored for validation
 */
export interface ValidationSchemaMetadata {
  /** Parameter index */
  index: number;
  /**
   * Where the value is read from. `"argument"` is a value that no part of
   * the request holds, such as the caller of `@principal()`: what the
   * handler is given is validated.
   */
  source: "body" | "query" | "params" | "headers" | "cookies" | "argument";
  /** Schema to validate against */
  schema?: unknown;
  /** Validation options */
  options?: ValidationOptions;
  /** Whether this metadata was auto-inferred from TypeScript types */
  inferred?: boolean;
  /**
   * Name of the individual parameter to validate (e.g. the "id" in
   * `@validatedParam("id", uuidSchema)`). When set, only that single value
   * is extracted from the source and validated, instead of the whole object.
   */
  paramName?: string;
  /** Written by `@Validate()`, which leaves the source to the parameter's own decorator. */
  byParameter?: boolean;
}

/** What a parameter decorator reads, as validation names it. */
const PARAMETER_SOURCES: Partial<Record<PARAMETER_TYPE, ValidationSchemaMetadata["source"]>> = {
  [PARAMETER_TYPE.BODY]: "body",
  [PARAMETER_TYPE.QUERY]: "query",
  [PARAMETER_TYPE.PARAMS]: "params",
  [PARAMETER_TYPE.HEADERS]: "headers",
  [PARAMETER_TYPE.COOKIES]: "cookies",
  [PARAMETER_TYPE.PRINCIPAL]: "argument",
};

/**
 * Where the value of a parameter comes from, for a schema that does not
 * say it: one its type names, or `@Validate()`.
 *
 * A parameter with no decorator stands for the body. `undefined` for the
 * request, the response and `next`, which are nobody's input.
 *
 * @param parameters - The handler's parameters, as the router reads them.
 * @param index - The parameter's position.
 */
export function sourceOfParameter(
  parameters: Array<ParameterMetadata> | undefined,
  index: number,
): Pick<ValidationSchemaMetadata, "source" | "paramName"> | undefined {
  const parameter = parameters?.find((one) => one.index === index);
  if (!parameter) return { source: "body" };
  const source = PARAMETER_SOURCES[parameter.type];
  if (!source) return undefined;
  // `@body("name")` gives the handler the whole body, whatever it names.
  return source === "body" || parameter.injectRoot
    ? { source }
    : { source, paramName: parameter.parameterName };
}

/**
 * Where a value comes from that is checked by the rules of its type alone.
 * Beside a parameter that names a schema, one with no decorator is left alone:
 * the handler gets the request, the response or `next` there.
 *
 * @param named - The parameters that name a schema.
 */
export function sourceOfTypedParameter(
  parameters: Array<ParameterMetadata> | undefined,
  index: number,
  named: ReadonlyArray<ValidationSchemaMetadata>,
): ReturnType<typeof sourceOfParameter> {
  const isLeftAlone = named.length > 0 && !parameters?.some((one) => one.index === index);
  const from = isLeftAlone ? undefined : sourceOfParameter(parameters, index);
  // The caller of `@principal()` is the application's own and not input.
  return from?.source === "argument" ? undefined : from;
}

/**
 * A parameter whose validated decorator names no schema, as in
 * `@validatedBody()` or `@validatedQuery("page", { group: "list" })`.
 */
export type SchemalessParameter = Pick<
  ValidationSchemaMetadata,
  "index" | "source" | "paramName" | "options"
>;

/**
 * Schema type - can be a class constructor, Zod schema, or any other schema type
 */
export type SchemaType = (new (...args: Array<unknown>) => unknown) | object;

/**
 * Options for validated decorators
 */
export interface ValidatedDecoratorOptions extends ValidationOptions {
  /** Force specific adapter by name */
  adapter?: string;
}

/** The keys an options object can have. */
const DECORATOR_OPTION_KEYS: ReadonlySet<string> = new Set([
  "group",
  "partial",
  "stripUnknown",
  "abortEarly",
  "smartDetection",
  "context",
  "adapter",
]);

/**
 * Whether a decorator argument is an options object and not a schema.
 *
 * Options are a plain object literal whose keys are all option names. A
 * schema is an object a validation library built, and it can have the
 * same names as methods: a zod or yup object schema has `partial()`.
 * Telling the two apart by `"partial" in value` took those schemas for
 * options, so the decorator recorded no schema and nothing was validated.
 */
function isDecoratorOptions(value: object): value is ValidatedDecoratorOptions {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  const keys = Object.keys(value);
  return (
    keys.length > 0 &&
    keys.every((key) => DECORATOR_OPTION_KEYS.has(key)) &&
    keys.every((key) => typeof (value as Record<string, unknown>)[key] !== "function")
  );
}

/**
 * Create a validated parameter decorator
 * @param source - Parameter source type
 * @param parameterType - The PARAMETER_TYPE enum value
 */
function createValidatedParamDecorator(
  source: "body" | "query" | "params" | "headers",
  parameterType: PARAMETER_TYPE,
): {
  (
    schema?: SchemaType | ValidatedDecoratorOptions,
    options?: ValidatedDecoratorOptions,
  ): ParameterDecorator;
  (name: string, schema?: SchemaType | ValidatedDecoratorOptions): ParameterDecorator;
} {
  return function (
    nameOrSchema?: string | SchemaType | ValidatedDecoratorOptions,
    schemaOrOptions?: SchemaType | ValidatedDecoratorOptions,
  ): ParameterDecorator {
    return function (
      target: object,
      propertyKey: string | symbol | undefined,
      parameterIndex: number,
    ): void {
      let paramName: string | undefined;
      let schema: SchemaType | undefined;
      let options: ValidatedDecoratorOptions | undefined;

      // Parse arguments based on type
      if (nameOrSchema === undefined) {
        // No arguments - just inject the whole object
      } else if (typeof nameOrSchema === "string") {
        // String argument - it's a parameter name (for query, params, headers).
        // An optional second argument provides the schema for that single value,
        // e.g. `@validatedParam("id", uuidSchema)`.
        paramName = nameOrSchema;

        if (typeof schemaOrOptions === "function") {
          schema = schemaOrOptions;
        } else if (typeof schemaOrOptions === "object" && schemaOrOptions !== null) {
          if (isDecoratorOptions(schemaOrOptions)) {
            options = schemaOrOptions;
          } else {
            schema = schemaOrOptions as SchemaType;
          }
        }
      } else if (typeof nameOrSchema === "function") {
        // Function (class constructor) - it's a schema
        schema = nameOrSchema;
      } else if (typeof nameOrSchema === "object") {
        // Object - could be schema (Zod, etc.) or options
        if (isDecoratorOptions(nameOrSchema)) {
          // It's options
          options = nameOrSchema as ValidatedDecoratorOptions;
        } else {
          // It's a schema (like Zod schema)
          schema = nameOrSchema as SchemaType;
        }
      }

      // A schema paired with a name allows trailing options: (schema, options)
      if (
        schema &&
        !options &&
        !paramName &&
        typeof schemaOrOptions === "object" &&
        schemaOrOptions !== null &&
        isDecoratorOptions(schemaOrOptions)
      ) {
        options = schemaOrOptions;
      }

      // Store basic parameter metadata using existing pattern
      const controller = target.constructor;
      let metadataList: Record<
        string,
        Array<{ index: number; injectRoot: boolean; parameterName?: string; type: PARAMETER_TYPE }>
      > = {};

      if (!Reflect.hasOwnMetadata(METADATA_KEY.controllerParameter, controller)) {
        Reflect.defineMetadata(METADATA_KEY.controllerParameter, metadataList, controller);
      } else {
        metadataList = Reflect.getOwnMetadata(METADATA_KEY.controllerParameter, controller);
      }

      const methodName = propertyKey as string;
      if (!metadataList[methodName]) {
        metadataList[methodName] = [];
      }

      metadataList[methodName].unshift({
        index: parameterIndex,
        injectRoot: paramName === undefined,
        parameterName: paramName,
        type: parameterType,
      });

      Reflect.defineMetadata(METADATA_KEY.controllerParameter, metadataList, controller);

      // Store validation schema metadata if provided
      if (schema) {
        const validationMetadata: ValidationSchemaMetadata = {
          index: parameterIndex,
          source,
          schema,
          options,
          paramName,
        };

        // Get existing validation metadata for this method
        let validationList: Array<ValidationSchemaMetadata> =
          Reflect.getOwnMetadata(
            METADATA_KEY.validationSchema,
            controller,
            propertyKey as string,
          ) || [];

        // Add new validation metadata
        validationList = [...validationList, validationMetadata];

        Reflect.defineMetadata(
          METADATA_KEY.validationSchema,
          validationList,
          controller,
          propertyKey as string,
        );
      } else {
        // Kept only so that the start can say the value is not validated.
        const parameter: SchemalessParameter = {
          index: parameterIndex,
          source,
          paramName,
          options,
        };
        Reflect.defineMetadata(
          METADATA_KEY.validatedWithoutSchema,
          [...getSchemalessParameters(controller, methodName), parameter],
          controller,
          methodName,
        );
      }
    };
  };
}

/**
 * Enhanced body decorator with validation support
 *
 * Name the schema. With none, `@validatedBody()` is checked only when
 * `this.Middleware.addValidation()` is on, the build emits decorator
 * metadata and the parameter's type is a class-validator class; otherwise
 * the value passes unchecked and development says so at the start (EXP3001).
 *
 * @example
 * ```typescript
 * // With class-validator schema
 * @Post("/users")
 * createUser(@validatedBody(CreateUserDTO) user: CreateUserDTO) {}
 *
 * // With Zod schema
 * const UserSchema = z.object({ email: z.string().email() });
 * @Post("/users")
 * createUser(@validatedBody(UserSchema) user: z.infer<typeof UserSchema>) {}
 *
 * // With validation options
 * @Post("/users")
 * createUser(@validatedBody(CreateUserDTO, { group: "create" }) user: CreateUserDTO) {}
 * ```
 */
export const validatedBody = createValidatedParamDecorator("body", PARAMETER_TYPE.BODY);

/**
 * Enhanced query decorator with validation support
 *
 * @example
 * ```typescript
 * // Extract single query param (backward compatible)
 * @Get("/search")
 * search(@query("page") page: number) {}
 *
 * // Validate a single query param against a schema
 * const pageSchema = z.coerce.number().int().min(1);
 * @Get("/search")
 * search(@validatedQuery("page", pageSchema) page: number) {}
 *
 * // Extract all query params with validation
 * @Get("/search")
 * search(@validatedQuery(SearchQueryDTO) query: SearchQueryDTO) {}
 * ```
 */
export const validatedQuery = createValidatedParamDecorator("query", PARAMETER_TYPE.QUERY);

/**
 * Enhanced param decorator with validation support
 *
 * @example
 * ```typescript
 * // Extract single route param (backward compatible)
 * @Get("/:id")
 * getUser(@param("id") id: string) {}
 *
 * // Validate a single route param against a schema
 * const uuidSchema = z.string().uuid();
 * @Get("/:id")
 * getUser(@validatedParam("id", uuidSchema) id: string) {}
 *
 * // Extract all route params with validation
 * @Get("/:userId/posts/:postId")
 * getPost(@validatedParam(RouteParamsDTO) params: RouteParamsDTO) {}
 * ```
 */
export const validatedParam = createValidatedParamDecorator("params", PARAMETER_TYPE.PARAMS);

/**
 * Enhanced headers decorator with validation support
 *
 * @example
 * ```typescript
 * // Extract single header (backward compatible)
 * @Get("/")
 * handle(@headers("authorization") auth: string) {}
 *
 * // Extract all headers with validation
 * @Get("/")
 * handle(@validatedHeaders(RequiredHeadersDTO) headers: RequiredHeadersDTO) {}
 * ```
 */
export const validatedHeaders = createValidatedParamDecorator("headers", PARAMETER_TYPE.HEADERS);

/**
 * Get validation schema metadata for a method. A handler inherited from a
 * parent controller has its parent's, as its route and its parameters are.
 * A class that names schemas for the method itself has its own.
 * @param target - Controller constructor
 * @param methodName - Method name
 * @returns Array of validation metadata
 */
export function getValidationMetadata(
  target: object,
  methodName: string,
): Array<ValidationSchemaMetadata> {
  const found: Array<ValidationSchemaMetadata> =
    Reflect.getMetadata(METADATA_KEY.validationSchema, target, methodName) || [];
  if (!found.some(({ byParameter }) => byParameter)) return found;

  // Read here and not in `@Validate()`: the decorator that says where the
  // value comes from may run after it.
  const parameters = getControllerParameterMetadata(target as NewableFunction)?.[methodName];
  return found.map((metadata) =>
    metadata.byParameter
      ? { ...metadata, ...sourceOfParameter(parameters, metadata.index) }
      : metadata,
  );
}

/**
 * Get the parameters of a method whose validated decorator names no
 * schema. A handler inherited from a parent controller has its parent's.
 * @param target - Controller constructor
 * @param methodName - Method name
 */
export function getSchemalessParameters(
  target: object,
  methodName: string,
): Array<SchemalessParameter> {
  return Reflect.getMetadata(METADATA_KEY.validatedWithoutSchema, target, methodName) || [];
}

/**
 * Check if a method has validation metadata
 * @param target - Controller constructor
 * @param methodName - Method name
 * @returns true if validation is configured
 */
export function hasValidationMetadata(target: object, methodName: string): boolean {
  const metadata = getValidationMetadata(target, methodName);
  return metadata.length > 0;
}

/**
 * @Validate decorator - marks a parameter for auto-validation
 * Can be used with any parameter decorator: the schema is applied to what
 * that decorator reads, and to the body where there is none.
 *
 * @example
 * ```typescript
 * @Post("/users")
 * createUser(
 *   @Validate(CreateUserDTO)
 *   @body() user: CreateUserDTO
 * ) {}
 * ```
 */
export function Validate<T = unknown>(
  schema: (new (...args: Array<unknown>) => T) | object,
  options?: ValidatedDecoratorOptions,
): ParameterDecorator {
  return function (
    target: object,
    propertyKey: string | symbol | undefined,
    parameterIndex: number,
  ): void {
    const controller = target.constructor;

    const validationMetadata: ValidationSchemaMetadata = {
      index: parameterIndex,
      source: "body",
      byParameter: true,
      schema,
      options,
    };

    // Get existing validation metadata for this method
    let validationList: Array<ValidationSchemaMetadata> =
      Reflect.getOwnMetadata(METADATA_KEY.validationSchema, controller, propertyKey as string) ||
      [];

    // Add new validation metadata
    validationList = [...validationList, validationMetadata];

    Reflect.defineMetadata(
      METADATA_KEY.validationSchema,
      validationList,
      controller,
      propertyKey as string,
    );
  };
}
