/**
 * Class-Validator Adapter
 * @module @expressots/core/validation
 *
 * Adapter for class-validator library - wraps existing ValidateDTO logic
 */

import { devWarning } from "../../../diagnostics/dev-warning.js";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { packageResolver } from "../../dto-validator/package-resolver.js";
import { isInstalled, nodeRequire } from "../../../utils/node-require.js";
import { validatorFault } from "../validator-fault.js";
import {
  IValidationAdapter,
  ValidationFieldError,
  ValidationOptions,
  ValidationResult,
} from "../validation.interface.js";

/** What a class with rules is refused with when nothing can apply them. */
function cannotApplyRules(
  schema: NewableFunction,
  missing: string,
  requestedBy?: string,
): FrameworkError {
  return new FrameworkError(
    `${schema.name || "A class"} declares validation rules, but ${missing} could not be loaded, so the rules cannot be applied.`,
    "EXP3002",
    {
      requestedBy,
      why: "accepting the value unchecked would let through what the rules forbid.",
      fix: "install class-validator and class-transformer in the application.",
    },
  );
}

/** What a value is refused with that no class can describe, as a list or `null`. */
function notAnObject(value: unknown): Array<ValidationFieldError> | undefined {
  const isList = Array.isArray(value);
  if (typeof value === "object" && value !== null && !isList) return undefined;
  const sent = value === null ? "null" : `a ${isList ? "list" : typeof value}`;
  return [
    {
      path: "",
      message: `must be an object, and ${sent} was sent`,
      code: "isObject",
      expected: "object",
    },
  ];
}

/**
 * Validation adapter for class-validator library
 *
 * Uses the existing packageResolver pattern to optionally load
 * class-validator and class-transformer packages.
 *
 * @example
 * ```typescript
 * // Register the adapter
 * validationRegistry.register(new ClassValidatorAdapter());
 *
 * // Use with a decorated DTO class
 * class CreateUserDTO {
 *     @IsEmail()
 *     email: string;
 *
 *     @MinLength(2)
 *     name: string;
 * }
 *
 * const result = await adapter.validate(data, CreateUserDTO);
 * ```
 */
export class ClassValidatorAdapter implements IValidationAdapter<NewableFunction> {
  readonly name = "class-validator";
  readonly priority = 100; // Highest priority - check first

  // Cache for loaded packages
  private classValidator: unknown = null;
  private classTransformer: unknown = null;
  private packagesLoaded = false;

  /**
   * Check if this adapter can handle the given schema
   * Class-validator works with class constructors that have validation decorators
   */
  canHandle(schema: unknown): boolean {
    // Must be a function (class constructor)
    if (typeof schema !== "function") {
      return false;
    }

    // Check for class-validator metadata
    // class-validator stores metadata using reflect-metadata
    try {
      const metadataStorage = this.getMetadataStorage();
      if (metadataStorage) {
        const targetMetadata = metadataStorage.getTargetValidationMetadatas(
          schema as NewableFunction,
          "",
          false,
          false,
        );
        return targetMetadata && targetMetadata.length > 0;
      }
    } catch {
      // If we can't check metadata, assume it might be a DTO class
      // and let validation proceed (will succeed if no validators)
    }

    // Fallback: check if it looks like a class (has prototype)
    return schema.prototype !== undefined;
  }

  /**
   * Refuse a class whose rules nothing can apply, because class-validator
   * or class-transformer is not installed. The adapter calls it when a
   * route is registered, so that the application does not start.
   *
   * @param schema - The class a value is validated against.
   * @param requestedBy - The handler that takes the value.
   * @internal
   */
  refuseUnappliedRules(schema: unknown, requestedBy: string): void {
    const missing = ["class-validator", "class-transformer"].filter(
      (name) => !isInstalled(name),
    );
    if (missing.length === 0 || typeof schema !== "function") return;
    if (!this.declaresRules(schema as NewableFunction)) return;
    throw cannotApplyRules(
      schema as NewableFunction,
      missing.join(" and "),
      requestedBy,
    );
  }

  /**
   * Validate data against a class-validator decorated class
   */
  async validate(
    data: unknown,
    schema: NewableFunction,
    options?: ValidationOptions,
  ): Promise<ValidationResult> {
    // Load packages if not already loaded
    await this.ensurePackagesLoaded();

    if (!this.classValidator || !this.classTransformer) {
      const missing = [
        this.classValidator ? "" : "class-validator",
        this.classTransformer ? "" : "class-transformer",
      ]
        .filter(Boolean)
        .join(" and ");

      // The class declares rules and nothing can apply them. Letting the
      // value through would accept exactly what the rules forbid, so the
      // request is refused, in every environment.
      if (this.declaresRules(schema)) {
        throw cannotApplyRules(schema, missing);
      }

      // A class with no rules has nothing to apply: the value passes, as
      // it would with the packages installed.
      devWarning("EXP3002", () => ({
        summary: `Validation skipped: ${missing} could not be loaded, so a value typed with a class-validator class is accepted unchecked.`,
        details: {
          fix: "install class-validator and class-transformer in the application.",
        },
      }));
      return { success: true, data };
    }

    const cv = this.classValidator as ClassValidatorModule;
    const ct = this.classTransformer as ClassTransformerModule;

    // Nothing was sent: the rules say which fields are missing, if any.
    const value = data === undefined ? {} : data;

    try {
      // Transform plain object to class instance
      const instance = ct.plainToInstance(schema, value, {
        enableImplicitConversion: true,
        groups: options?.group ? [options.group] : undefined,
        excludeExtraneousValues: options?.stripUnknown,
      });

      // Validate the instance
      const errors = await cv.validate(instance as object, {
        groups: options?.group ? [options.group] : undefined,
        skipMissingProperties: options?.partial,
        whitelist: options?.stripUnknown,
        forbidNonWhitelisted: false,
        stopAtFirstError: options?.abortEarly,
      });

      if (errors.length === 0) {
        return { success: true, data: instance };
      }

      return {
        success: false,
        errors: notAnObject(value) ?? this.mapErrors(errors),
      };
    } catch (error) {
      const errors = notAnObject(value);
      if (errors) return { success: false, errors };
      return {
        success: false,
        errors: [validatorFault(error)],
      };
    }
  }

  /**
   * Transform data without validation
   */
  async transform(data: unknown, schema: NewableFunction): Promise<unknown> {
    await this.ensurePackagesLoaded();

    if (!this.classTransformer) {
      return data;
    }

    const ct = this.classTransformer as ClassTransformerModule;
    return ct.plainToInstance(schema, data, {
      enableImplicitConversion: true,
    });
  }

  /**
   * Map class-validator errors to our ValidationFieldError format
   * @internal
   */
  mapErrors(
    errors: Array<ClassValidatorError>,
    parentPath = "",
  ): Array<ValidationFieldError> {
    return errors.flatMap((error) => {
      const path = parentPath
        ? `${parentPath}.${error.property}`
        : error.property;

      // Handle nested errors
      if (error.children && error.children.length > 0) {
        return this.mapErrors(error.children, path);
      }

      // Get constraint messages
      const constraints = error.constraints || {};
      const messages = Object.values(constraints);
      const codes = Object.keys(constraints);

      // Create helpful error with example and hint
      const validationError: ValidationFieldError = {
        path,
        message: messages.join(", ") || "Validation failed",
        code: codes[0] || "validation_error",
        received: error.value,
        constraints,
        ...this.getHelpfulInfo(path, codes[0]),
      };

      return [validationError];
    });
  }

  /**
   * Get helpful information (example and hint) based on the error type
   */
  private getHelpfulInfo(
    path: string,
    code: string | undefined,
  ): { example?: unknown; hint?: string; expected?: string } {
    const fieldName = path.split(".").pop() || path;

    // Provide helpful info based on common validation codes
    switch (code) {
      case "isEmail":
        return {
          expected: "valid email address",
          example: "user@example.com",
          hint: "Check for missing @ symbol or domain",
        };

      case "isNotEmpty":
        return {
          expected: "non-empty value",
          example: fieldName.toLowerCase().includes("email")
            ? "user@example.com"
            : "example value",
          hint: "This field is required",
        };

      case "minLength":
        return {
          expected: "string with minimum length",
          hint: "The value is too short",
        };

      case "maxLength":
        return {
          expected: "string within maximum length",
          hint: "The value is too long",
        };

      case "isInt":
      case "isNumber":
        return {
          expected: "number",
          example: 42,
          hint: "Remove quotes and non-numeric characters",
        };

      case "isBoolean":
        return {
          expected: "boolean",
          example: true,
          hint: "Use true, false, 1, or 0",
        };

      case "isUUID":
        return {
          expected: "valid UUID",
          example: "550e8400-e29b-41d4-a716-446655440000",
          hint: "UUID format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
        };

      case "isUrl":
      case "isURL":
        return {
          expected: "valid URL",
          example: "https://example.com",
          hint: "Include protocol (http:// or https://)",
        };

      case "isPhoneNumber":
        return {
          expected: "valid phone number",
          example: "+1234567890",
          hint: "Include country code",
        };

      case "isDate":
      case "isDateString":
        return {
          expected: "valid date",
          example: "2024-01-15",
          hint: "Use ISO 8601 format (YYYY-MM-DD)",
        };

      case "isArray":
        return {
          expected: "array",
          example: [],
          hint: "Provide an array value",
        };

      default:
        return {};
    }
  }

  /**
   * Ensure class-validator and class-transformer packages are loaded
   */
  private async ensurePackagesLoaded(): Promise<void> {
    if (this.packagesLoaded) {
      return;
    }

    this.classValidator = await packageResolver("class-validator");
    this.classTransformer = await packageResolver("class-transformer");
    this.packagesLoaded = true;
  }

  /**
   * Try to get the class-validator metadata storage
   */
  private getMetadataStorage(): MetadataStorage | null {
    try {
      const cv = nodeRequire<{ getMetadataStorage?: () => MetadataStorage }>(
        "class-validator",
      );
      return cv.getMetadataStorage?.() || null;
    } catch {
      return null;
    }
  }

  /**
   * Whether a class carries class-validator rules.
   *
   * class-validator keeps every rule in one store on the global object,
   * whichever copy of the package the application's classes were
   * decorated with. That store is read directly when the package itself
   * cannot be loaded from here, which is the case this question is asked
   * in.
   */
  private declaresRules(schema: NewableFunction): boolean {
    const storage =
      this.getMetadataStorage() ??
      (globalThis as { classValidatorMetadataStorage?: MetadataStorage })
        .classValidatorMetadataStorage ??
      null;
    if (!storage) return false;
    try {
      const rules = storage.getTargetValidationMetadatas(
        schema,
        "",
        false,
        false,
      );
      return Array.isArray(rules) && rules.length > 0;
    } catch {
      return false;
    }
  }
}

// Type definitions for class-validator (to avoid dependency)
interface ClassValidatorError {
  property: string;
  value?: unknown;
  constraints?: Record<string, string>;
  children?: Array<ClassValidatorError>;
}

interface ClassValidatorModule {
  validate(
    object: object,
    options?: {
      groups?: Array<string>;
      skipMissingProperties?: boolean;
      whitelist?: boolean;
      forbidNonWhitelisted?: boolean;
      stopAtFirstError?: boolean;
    },
  ): Promise<Array<ClassValidatorError>>;
}

interface ClassTransformerModule {
  plainToInstance(
    cls: NewableFunction,
    plain: unknown,
    options?: {
      enableImplicitConversion?: boolean;
      groups?: Array<string>;
      excludeExtraneousValues?: boolean;
    },
  ): unknown;
}

interface MetadataStorage {
  getTargetValidationMetadatas(
    target: NewableFunction,
    targetName: string,
    always: boolean,
    strictGroups: boolean,
  ): Array<unknown>;
}

// Type alias for class constructor
type NewableFunction = new (...args: Array<unknown>) => unknown;
