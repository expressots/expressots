/**
 * Validation Service
 * @module @expressots/adapter-express
 *
 * Service for validating request parameters using the Smart Validation System.
 * Integrates with the route handler to automatically validate parameters.
 */

import type { Request, Response } from "express";
import {
  ValidationRegistry,
  SmartFieldDetector,
  HelpfulErrorFormatter,
  ValidationResult,
  ValidationFieldError,
  ValidationConfig,
  getParameterType,
  hasClassValidatorDecorators,
  detectSchemaType,
  ClassValidatorAdapter,
  FrameworkError,
  YupValidatorAdapter,
  ZodValidatorAdapter,
  PROBLEM_JSON,
  errorTypeUri,
  problemInstance,
} from "@expressots/core";
import { warnIfBodyTypeUnknown } from "./dev-warnings.js";
import { copyOf, TypeRulesAdapter } from "./type-rules.js";
import {
  getValidationMetadata,
  sourceOfParameter,
  ValidationSchemaMetadata,
} from "./validation-decorators.js";
import { getControllerParameterMetadata } from "./utils.js";
import type { NewableFunction } from "./interfaces.js";

/** The parameters of a handler to validate, for this many arguments. */
interface ValidationPlan {
  argumentCount: number;
  parameters: ReadonlyArray<ValidationSchemaMetadata>;
}

/**
 * Validation Service
 *
 * Handles validation of request parameters (body, query, params, headers)
 * using the configured validation adapters and smart field detection.
 */
export class ValidationService {
  private registry: ValidationRegistry;
  /** The rules of a type beside a parameter that names a schema. */
  private typeRules: ValidationRegistry;
  private smartDetector: SmartFieldDetector;
  private errorFormatter: HelpfulErrorFormatter;
  private enabled = false;
  private config: ValidationConfig = {};
  private problemJson = false;
  /** What {@link parametersToValidate} found, by controller and method. */
  private planned = new WeakMap<object, Map<string, ValidationPlan>>();

  constructor() {
    this.registry = new ValidationRegistry();
    this.typeRules = new ValidationRegistry();
    this.typeRules.register(new TypeRulesAdapter());
    this.smartDetector = new SmartFieldDetector();
    this.errorFormatter = new HelpfulErrorFormatter();
  }

  /**
   * Enable the validation service with the given configuration
   * @param config - Validation configuration
   */
  enable(config: ValidationConfig = {}): void {
    this.enabled = true;
    this.config = config;
    this.planned = new WeakMap();
    this.registry.configure(config);
    this.typeRules.configure(config);

    // Register built-in adapters automatically
    this.registerBuiltInAdapters();

    // Set smart detection
    if (config.smartDetection !== undefined) {
      this.smartDetector.setEnabled(config.smartDetection);
    }
  }

  /**
   * Answer a failed validation with a problem document
   * (`application/problem+json`), as the application asked for its errors
   * with `setErrorHandler({ problemJson: true })`.
   *
   * @param enabled - Whether problem documents were asked for.
   */
  setProblemJson(enabled: boolean): void {
    this.problemJson = enabled;
  }

  /**
   * Enable validation for explicit schemas only: a schema named in a
   * decorator, as in `@validatedBody(CreateUserSchema)`, is applied, and
   * nothing is inferred from parameter types or field names.
   *
   * This is the state of an application that never called
   * `this.Middleware.addValidation()`. A decorator that names a schema
   * says the value is validated, so it is, whether or not the rest of the
   * validation system was switched on.
   */
  enableExplicitOnly(): void {
    this.enabled = true;
    this.config = { autoDetection: false, smartDetection: false };
    this.planned = new WeakMap();
    this.registry.configure(this.config);
    this.registerBuiltInAdapters();
    this.smartDetector.setEnabled(false);
  }

  /**
   * Register built-in validation adapters: class-validator classes, zod
   * schemas and yup schemas. Each recognises its own schemas by shape
   * and loads its library only to use it, so registering one for a
   * library the application does not have costs nothing.
   *
   * Other libraries are registered via config.adapters.
   * @private
   */
  private registerBuiltInAdapters(): void {
    for (const Adapter of [ClassValidatorAdapter, ZodValidatorAdapter, YupValidatorAdapter]) {
      try {
        this.registry.register(new Adapter());
      } catch {
        // Adapter instantiation failed
      }
    }

    // Register user-provided adapters from config
    if (this.config.adapters) {
      for (const AdapterClass of this.config.adapters) {
        try {
          const adapter = new AdapterClass();
          this.registry.register(adapter);
        } catch {
          // Adapter instantiation failed
        }
      }
    }
  }

  /**
   * Disable the validation service
   */
  disable(): void {
    this.enabled = false;
  }

  /**
   * Check if validation is enabled
   */
  /**
   * Whether the service can have work for a handler none of whose
   * parameters names a schema: it infers one from the parameter types, or
   * it detects fields by name. With both off, such a handler has nothing
   * to validate.
   */
  appliesWithoutSchema(): boolean {
    return this.config.autoDetection !== false || this.smartDetector.isEnabled();
  }

  /**
   * Whether the type of a handler's parameter is read to find its rules:
   * `addValidation()` is on, and not with `autoDetection: false`.
   */
  readsTypes(): boolean {
    return this.enabled && this.config.autoDetection !== false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Get the validation registry for adapter management
   */
  getRegistry(): ValidationRegistry {
    return this.registry;
  }

  /**
   * Get the smart field detector
   */
  getSmartDetector(): SmartFieldDetector {
    return this.smartDetector;
  }

  /**
   * Get the error formatter
   */
  getErrorFormatter(): HelpfulErrorFormatter {
    return this.errorFormatter;
  }

  /**
   * Validate request parameters based on controller method metadata
   * @param req - Express request
   * @param res - Express response
   * @param controllerConstructor - Controller class constructor
   * @param methodName - Method name
   * @param args - Current parameter values
   * @returns Validated and transformed arguments, or null if validation failed (response sent)
   */
  async validateParameters(
    req: Request,
    res: Response,
    controllerConstructor: NewableFunction,
    methodName: string,
    args: Array<unknown>,
  ): Promise<Array<unknown> | null> {
    if (!this.enabled) {
      return args;
    }

    const validationMetadata = this.parametersToValidate(
      controllerConstructor,
      methodName,
      args.length,
    );

    if (validationMetadata.length === 0) {
      // No explicit validation - try smart detection if enabled
      if (this.smartDetector.isEnabled()) {
        const smartErrors = await this.validateWithSmartDetection(req);
        if (smartErrors.length > 0) {
          this.sendValidationError(res, smartErrors);
          return null;
        }
      }
      return args;
    }

    // Validate each parameter with schema
    const validatedArgs = [...args];
    const allErrors: Array<ValidationFieldError> = [];
    const besideNamed = !validationMetadata[0].inferred;

    for (const metadata of validationMetadata) {
      if (metadata.inferred && besideNamed) {
        // The handler gets the value as it arrived.
        const errors = await this.checkAsItArrived(args[metadata.index], metadata);
        allErrors.push(...this.scopeErrorsToParam(errors, metadata));
        continue;
      }
      this.assertSchemaCanBeApplied(metadata, `${controllerConstructor.name}.${methodName}`);
      const paramValue = this.getParameterValue(req, metadata, args);
      const result = await this.validateValue(paramValue, metadata);

      if (!result.success) {
        allErrors.push(...this.scopeErrorsToParam(result.errors || [], metadata));
      } else {
        // Update argument with validated/transformed data
        validatedArgs[metadata.index] = result.data;
      }
    }

    if (allErrors.length > 0) {
      this.sendValidationError(res, allErrors);
      return null;
    }

    return validatedArgs;
  }

  /**
   * Refuse a schema object that a decorator names and no adapter can
   * apply: a schema built by a library the framework has no adapter for.
   *
   * Without this the value was accepted unchecked: the decorator says it
   * is validated, and nothing validated it.
   */
  private assertSchemaCanBeApplied(
    metadata: ValidationSchemaMetadata,
    where: string,
    fix = "register an adapter for it: this.Middleware.addValidation({ adapters: [YourAdapter] }).",
  ): void {
    if (!metadata.schema || metadata.inferred) return;
    // A class is class-validator's to apply, and one that declares no
    // rules has nothing to apply: its value passes, as it always has.
    if (typeof metadata.schema === "function") return;

    const forced = (metadata.options as { adapter?: string } | undefined)?.adapter;
    const adapter = forced ? this.registry.get(forced) : this.registry.detect(metadata.schema);
    if (adapter) return;

    throw new FrameworkError(
      forced
        ? `The validated ${metadata.source} of ${where} asks for the adapter "${forced}", which is not registered.`
        : `No validator can apply the schema given for the validated ${metadata.source} of ${where}.`,
      "EXP3004",
      {
        why: forced
          ? "the value would be accepted unchecked, so the request is refused."
          : "the framework applies class-validator classes, zod schemas and yup schemas, and this is none of them. The value would be accepted unchecked, so the request is refused.",
        fix,
      },
    );
  }

  /**
   * Validate one value of a request against the schema a route names,
   * outside a controller. It is what a validated decorator does, for a
   * route written as a function.
   *
   * A value that does not pass is answered here, with the same response a
   * controller's validated parameter gets.
   *
   * @param res - Response to answer on when the value does not pass.
   * @param value - The value to validate, e.g. `req.body`.
   * @param metadata - The schema and where the value came from.
   * @param where - The route, for the message when no adapter applies.
   * @returns The validated value, or that a response was sent.
   */
  async validateForRoute(
    res: Response,
    value: unknown,
    metadata: ValidationSchemaMetadata,
    where: string,
  ): Promise<{ passed: true; data: unknown } | { passed: false }> {
    this.assertSchemaCanBeApplied(
      metadata,
      where,
      "give it a class-validator class, a zod schema or a yup schema.",
    );
    const result = await this.validateValue(value, metadata);
    if (!result.success) {
      this.sendValidationError(res, this.scopeErrorsToParam(result.errors || [], metadata));
      return { passed: false };
    }
    return { passed: true, data: result.data };
  }

  /**
   * The parameters of a handler to validate: those whose decorator names a
   * schema and, unless `autoDetection` is off, each other one whose type has
   * rules. The named ones come first. It is worked out at the first request to
   * the handler and kept.
   */
  private parametersToValidate(
    controllerConstructor: NewableFunction,
    methodName: string,
    argumentCount: number,
  ): ReadonlyArray<ValidationSchemaMetadata> {
    let methods = this.planned.get(controllerConstructor);
    if (!methods) {
      methods = new Map();
      this.planned.set(controllerConstructor, methods);
    }
    const known = methods.get(methodName);
    if (known?.argumentCount === argumentCount) return known.parameters;

    let parameters = getValidationMetadata(controllerConstructor, methodName);
    if (this.config.autoDetection !== false) {
      parameters = [
        ...parameters,
        ...this.inferValidationFromTypes(
          controllerConstructor,
          methodName,
          argumentCount,
          parameters,
        ),
      ];
      if (!parameters.some(({ source }) => source === "body")) {
        warnIfBodyTypeUnknown(controllerConstructor, methodName);
      }
    }
    methods.set(methodName, { argumentCount, parameters });
    return parameters;
  }

  /**
   * The classes whose rules are applied to a parameter beside one that names a
   * schema, by class-validator.
   */
  typesBesideNamed(
    controllerConstructor: NewableFunction,
    methodName: string,
  ): Array<NewableFunction> {
    const named = getValidationMetadata(controllerConstructor, methodName);
    if (named.length === 0 || !this.readsTypes()) return [];
    return this.inferValidationFromTypes(controllerConstructor, methodName, 64, named)
      .map(({ schema }) => schema as NewableFunction)
      .filter((schema) => this.registry.detect(schema)?.constructor === ClassValidatorAdapter);
  }

  /**
   * Infer validation metadata from TypeScript type information, for the
   * parameters that are not among `named`.
   * Uses reflect-metadata to get parameter types and automatically
   * detect class-validator DTOs or Zod schemas. The rules are applied to
   * what the parameter's decorator reads. The caller of `@principal()` is
   * the application's own and not input, so its class is left alone.
   */
  private inferValidationFromTypes(
    controllerConstructor: NewableFunction,
    methodName: string,
    argumentCount: number,
    named: ReadonlyArray<ValidationSchemaMetadata>,
  ): Array<ValidationSchemaMetadata> {
    const inferredMetadata: Array<ValidationSchemaMetadata> = [];
    const parameters = getControllerParameterMetadata(controllerConstructor)?.[methodName];

    // The loop is bounded by the controller method's parameter count, but
    // args can be influenced by request data — cap it so a forged large
    // .length cannot drive an unbounded iteration.
    const paramCount = Math.min(argumentCount, 64);
    for (let i = 0; i < paramCount; i++) {
      if (named.some(({ index }) => index === i)) continue;

      const typeInfo = getParameterType(controllerConstructor.prototype, methodName, i);

      if (!typeInfo || !typeInfo.type) continue;

      // Beside a named schema only what a decorator reads is checked.
      if (named.length > 0 && !parameters?.some(({ index }) => index === i)) continue;

      const from = sourceOfParameter(parameters, i);
      if (!from || from.source === "argument") continue;

      const schemaType = detectSchemaType(typeInfo.type);

      // Only infer validation for class-validator DTOs or Zod schemas
      if (schemaType === "class-validator" || schemaType === "zod") {
        inferredMetadata.push({
          index: i,
          ...from,
          schema: typeInfo.type as NewableFunction | object,
          inferred: true, // Mark as auto-inferred
        });
      } else if (schemaType === "class" && hasClassValidatorDecorators(typeInfo.type)) {
        // Double-check for class-validator decorators
        inferredMetadata.push({
          index: i,
          ...from,
          schema: typeInfo.type as NewableFunction,
          inferred: true,
        });
      }
    }

    return inferredMetadata;
  }

  /**
   * Validate a single value against a schema
   */
  async validateValue(
    value: unknown,
    metadata: ValidationSchemaMetadata,
  ): Promise<ValidationResult> {
    if (!metadata.schema) {
      return { success: true, data: value };
    }

    const result = await this.registry.validate(value, metadata.schema, {
      ...this.config.defaultOptions,
      ...metadata.options,
    });

    // If validation passed and smart detection is enabled, also run smart detection
    if (
      result.success &&
      this.smartDetector.isEnabled() &&
      typeof result.data === "object" &&
      result.data !== null
    ) {
      const smartErrors = this.smartDetector.validateObject(result.data as Record<string, unknown>);
      if (smartErrors.length > 0) {
        return {
          success: false,
          errors: smartErrors,
        };
      }
    }

    return result;
  }

  /**
   * The rules that a value breaks, for a parameter validated by its type
   * beside one that names a schema. Only the rules of the class count: there
   * is no smart detection, and nothing is converted or taken away.
   */
  private async checkAsItArrived(
    value: unknown,
    { schema, paramName }: ValidationSchemaMetadata,
  ): Promise<Array<ValidationFieldError>> {
    // A single query value, header or cookie that was not sent breaks no rule.
    if (paramName && value === undefined) return [];

    // An adapter of the application for classes keeps its say.
    const options = { ...this.config.defaultOptions, stripUnknown: false };
    const result =
      this.registry.detect(schema)?.constructor === ClassValidatorAdapter
        ? await this.typeRules.validate(value, schema, options)
        : await this.registry.validate(copyOf(value), schema, options);
    return result.success ? [] : (result.errors ?? []);
  }

  /**
   * Get the parameter value from the request.
   * When the metadata targets a single named parameter (e.g.
   * `@validatedParam("id", uuidSchema)`), only that value is returned.
   */
  private getParameterValue(
    req: Request,
    metadata: ValidationSchemaMetadata,
    args: Array<unknown>,
  ): unknown {
    let container: unknown;

    switch (metadata.source) {
      case "body":
        container = req.body;
        break;
      case "query":
        container = req.query;
        break;
      case "params":
        container = req.params;
        break;
      case "headers":
        container = req.headers;
        break;
      case "cookies":
        container = req.cookies;
        break;
      case "argument":
        return args[metadata.index];
      default:
        return undefined;
    }

    if (metadata.paramName && container && typeof container === "object") {
      // HTTP header names are case-insensitive; Express lowercases them
      const key =
        metadata.source === "headers" ? metadata.paramName.toLowerCase() : metadata.paramName;
      return (container as Record<string, unknown>)[key];
    }

    return container;
  }

  /**
   * Rewrite error paths so single-parameter validation errors point to the
   * named parameter (e.g. "id") instead of an empty root path.
   */
  private scopeErrorsToParam(
    errors: Array<ValidationFieldError>,
    metadata: ValidationSchemaMetadata,
  ): Array<ValidationFieldError> {
    if (!metadata.paramName) {
      return errors;
    }

    return errors.map((error) => ({
      ...error,
      path: error.path ? `${metadata.paramName}.${error.path}` : metadata.paramName!,
    }));
  }

  /**
   * Validate request data using smart field detection
   */
  private async validateWithSmartDetection(req: Request): Promise<Array<ValidationFieldError>> {
    const errors: Array<ValidationFieldError> = [];

    // Validate body if present
    if (req.body && typeof req.body === "object") {
      const bodyErrors = this.smartDetector.validateObject(req.body as Record<string, unknown>);
      errors.push(...bodyErrors);
    }

    // Validate query if present
    if (req.query && typeof req.query === "object") {
      const queryErrors = this.smartDetector.validateObject(req.query as Record<string, unknown>);
      errors.push(...queryErrors);
    }

    return errors;
  }

  /**
   * Send validation error response
   */
  private sendValidationError(res: Response, errors: Array<ValidationFieldError>): void {
    const format = this.config.errorFormat || "helpful";
    const formattedErrors = this.errorFormatter.format(errors, format);

    if (!this.problemJson) {
      // Optional: a unit test may hand in a response of `{ status, json }`.
      res.type?.("json");
      res.status(400).json(formattedErrors);
      return;
    }

    // The configured format's own members are kept: `errors` is what a
    // client reads. The members every problem document has are set around
    // them, so this failure parses like any other.
    const members = { ...(formattedErrors as unknown as Record<string, unknown>) };
    delete members.type;
    delete members.title;
    delete members.status;
    const request = (res as Response & { req?: Request }).req;
    const instance = problemInstance(request?.originalUrl || request?.url);
    res
      .status(400)
      .type(PROBLEM_JSON)
      .json({
        type: errorTypeUri("validation-failed"),
        title: "Validation Failed",
        status: 400,
        detail: `${errors.length} validation error(s) occurred`,
        ...(instance ? { instance } : {}),
        errorCode: "EXP3003",
        ...members,
      });
  }
}
