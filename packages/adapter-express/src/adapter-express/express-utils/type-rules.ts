// The class-validator rules of a parameter's type, beside a parameter whose
// decorator names a schema. The value is only looked at: what class-transformer
// makes of it is checked, and the handler gets the value as it arrived.

import {
  ClassValidatorAdapter,
  type IValidationAdapter,
  type ValidationOptions,
  type ValidationResult,
} from "@expressots/core";
import { appRequire } from "./app-require.js";
import type { NewableFunction } from "./interfaces.js";

type Fields = Record<string, unknown>;
type RuleErrors = Parameters<ClassValidatorAdapter["mapErrors"]>[0];

interface RulePackages {
  validate(value: unknown, options: object): Promise<RuleErrors>;
  plainToInstance(type: NewableFunction, value: unknown, options: object): unknown;
}

const PACKAGES = ["class-validator", "class-transformer"] as const;

/** The two packages, or the names of those that cannot be loaded. */
export function loadRulePackages(): { packages: RulePackages } | { missing: Array<string> } {
  const require = appRequire();
  const missing: Array<string> = [];
  const loaded: Array<object> = [];
  for (const name of PACKAGES) {
    try {
      loaded.push(require(name) as object);
    } catch {
      missing.push(name);
    }
  }
  return missing.length > 0 ? { missing } : { packages: Object.assign({}, ...loaded) };
}

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null;

/** Names that class-transformer passes over in a value. */
const PASSED_OVER = new Set(["__proto__", "constructor"]);

/**
 * A copy of the objects and lists of a request, because class-transformer
 * changes what it reads: it removes the property that a discriminator names.
 */
export function copyOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyOf);
  if (!isObject(value)) return value;
  const prototype: unknown = Object.getPrototypeOf(value);
  // `{ constructor: … }` in a request has the prototype of any other object.
  if (prototype !== null && prototype !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PASSED_OVER.has(key))
      .map(([key, one]) => [key, copyOf(one)]),
  );
}

/**
 * Complete `whole`, which was made without `@Expose()` and `@Exclude()`:
 *
 * - with what `@Expose()` put under another name, from `exposed`;
 * - with each object that arrived where the type says text, a number or a
 *   boolean, from `sent`: converted to such a value it would pass its rules.
 */
function complete(whole: unknown, exposed: unknown, sent: unknown, value: unknown): void {
  if (!isObject(whole) || !isObject(sent) || !isObject(value)) return;
  if (isObject(exposed)) {
    for (const key of Object.keys(exposed)) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) whole[key] = exposed[key];
    }
  }
  for (const key of Object.keys(value)) {
    if (PASSED_OVER.has(key) || !isObject(sent[key])) continue;
    if (isObject(whole[key])) {
      complete(whole[key], isObject(exposed) ? exposed[key] : undefined, sent[key], value[key]);
    } else {
      whole[key] = sent[key];
    }
  }
}

/**
 * The rules of the class that a value breaks. The value is not changed.
 *
 * A body that did not arrive is checked as an empty one.
 */
async function findBrokenRules(
  { plainToInstance, validate }: RulePackages,
  type: NewableFunction,
  value: unknown,
  { group, partial, abortEarly }: ValidationOptions,
): Promise<RuleErrors> {
  const groups = group ? [group] : undefined;
  const make = (options: object): unknown =>
    plainToInstance(type, copyOf(value ?? {}), { groups, ...options });

  const whole = make({ enableImplicitConversion: true, ignoreDecorators: true });
  complete(
    whole,
    make({ enableImplicitConversion: true }),
    make({ ignoreDecorators: true }),
    value ?? {},
  );

  const errors = await validate(whole, {
    groups,
    skipMissingProperties: partial,
    stopAtFirstError: abortEarly,
  });
  // class-validator refuses an object for which it finds no rule. For an
  // object of this class that means: none of its rules is in the group.
  const noRuleInGroup =
    group && errors.length === 1 && errors[0].constraints?.unknownValue && whole instanceof type;
  return noRuleInGroup ? [] : errors;
}

/** Applies class-validator rules to a value that the handler gets as it arrived. */
export class TypeRulesAdapter implements IValidationAdapter<NewableFunction> {
  readonly name = "type-rules";
  readonly priority = 100;
  private rules?: ReturnType<typeof loadRulePackages>;

  canHandle(schema: unknown): boolean {
    return typeof schema === "function";
  }

  async validate(
    value: unknown,
    type: NewableFunction,
    options: ValidationOptions = {},
  ): Promise<ValidationResult> {
    this.rules ??= loadRulePackages();
    // The start has said that the rules are not applied.
    if ("missing" in this.rules) return { success: true, data: value };

    const errors = await findBrokenRules(this.rules.packages, type, value, options);
    return errors.length === 0
      ? { success: true, data: value }
      : { success: false, errors: new ClassValidatorAdapter().mapErrors(errors) };
  }
}
