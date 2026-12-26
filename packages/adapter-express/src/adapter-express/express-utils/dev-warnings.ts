// Development warnings about a handler, raised at the start when all that
// is needed is known there, and on the request path otherwise.
//
// Each reports a case where the request is served and the framework did
// less than the handler's source says. They print once, outside
// production, through `devWarning` in `@expressots/core`.

import type { Request } from "express";
import {
  ClassValidatorAdapter,
  detectSchemaType,
  devWarning,
  devWarningsEnabled,
} from "@expressots/core";
import { PARAMETER_TYPE } from "./constants.js";
import type { NewableFunction, ParameterMetadata } from "./interfaces.js";
import { getControllerParameterMetadata } from "./utils.js";
import {
  getSchemalessParameters,
  getValidationMetadata,
  sourceOfParameter,
  type SchemalessParameter,
} from "./validation-decorators.js";
import type { ValidationService } from "./validation-service.js";

/** Handlers already looked at by {@link warnIfBodyTypeUnknown}, by class. */
const checkedHandlers = new WeakMap<object, Set<string>>();

/** Record a handler as looked at. `false` when it already was. */
function firstLook(controller: NewableFunction, methodName: string): boolean {
  let methods = checkedHandlers.get(controller);
  if (!methods) {
    methods = new Set();
    checkedHandlers.set(controller, methods);
  }
  if (methods.has(methodName)) return false;
  methods.add(methodName);
  return true;
}

/** Whether a handler takes the request body as a parameter. */
function takesBody(parameters: Array<ParameterMetadata> | undefined): boolean {
  return parameters?.some((parameter) => parameter.type === PARAMETER_TYPE.BODY) ?? false;
}

/**
 * Whether the request's headers say it has a body. A request without
 * headers has none: a warning must never be what breaks a request.
 */
function carriesBody(req: Request): boolean {
  const headers = req.headers ?? {};
  return Number(headers["content-length"]) > 0 || headers["transfer-encoding"] !== undefined;
}

/**
 * Media type of the request, without its parameters, and reduced to the
 * characters a media type can hold: it comes from the client and ends up
 * in a log line.
 */
function mediaType(req: Request): string {
  const header = req.headers?.["content-type"] ?? "";
  return header
    .split(";")[0]
    .replace(/[^\w.+/-]/g, "")
    .slice(0, 80);
}

/**
 * Warn when a handler takes `@body()` and gets `undefined` although the
 * request carried a body: no body parser handled it. The handler then
 * fails somewhere else, usually with a `TypeError` on a property of
 * `undefined`, which points at application code and not at the missing
 * middleware.
 *
 * @param req - The request being served.
 * @param parameters - Parameter metadata of the handler.
 * @param handler - The handler's name, e.g. `UserController.create`.
 */
export function warnIfBodyNotParsed(
  req: Request,
  parameters: Array<ParameterMetadata> | undefined,
  handler: string,
): void {
  if (req.body !== undefined || !takesBody(parameters) || !carriesBody(req)) return;

  devWarning("EXP2001", () => {
    const type = mediaType(req);
    return {
      summary: `@body() is undefined in ${handler}, but the request carried a body.`,
      details: {
        why: type
          ? `no body parser handled it. Either none is registered, or none accepts the content type "${type}".`
          : "no body parser handled it. Either none is registered, or the request has no Content-Type for one to match.",
        fix: "call this.Middleware.parse() in configureServices() for JSON and URL-encoded bodies, or add a parser for the content type.",
      },
    };
  });
}

/**
 * Warn when validation is on and the type of a handler's `@body()` cannot
 * be read, because the build emitted no decorator metadata. The body is
 * then accepted without the checks its class declares, while the same
 * source built with `tsc` rejects it.
 *
 * Call it when no validation could be inferred for the handler. Each
 * handler is looked at once.
 *
 * @param controller - The controller class.
 * @param methodName - The handler's method name.
 */
export function warnIfBodyTypeUnknown(controller: NewableFunction, methodName: string): void {
  if (!firstLook(controller, methodName)) return;

  if (!takesBody(getControllerParameterMetadata(controller)?.[methodName])) return;
  // With metadata, a type that carries no rules (an interface, `any`) shows
  // up as `Object`. `undefined` means nothing was emitted for the method.
  if (Reflect.getMetadata("design:paramtypes", controller.prototype, methodName) !== undefined) {
    return;
  }

  devWarning("EXP3001", () => ({
    summary: `Validation is on, but the type of @body() in ${controller.name}.${methodName} is unknown at runtime, so its rules are not applied.`,
    details: {
      why: "this build emitted no decorator metadata (design:paramtypes). tsx and esbuild never emit it; tsc does when emitDecoratorMetadata is on. Every handler with a typed body is affected; this is reported once.",
      fix: "name the schema in the decorator, @validatedBody(YourDto), which does not depend on emitted metadata, or run a build that emits it.",
    },
  }));
}

/**
 * Refuse a handler whose value is validated by a class with rules when the
 * packages that apply them are not installed. Unlike the warnings here it
 * holds in every environment: every request to the handler would fail.
 *
 * It looks at the classes `ValidationService.validateParameters()` uses:
 * those the decorators name, or, when none is named and types are read,
 * the types of the parameters.
 *
 * @param controller - The controller class.
 * @param methodName - The handler's method name.
 * @param service - The application's validation service.
 */
export function refuseUnappliedRules(
  controller: NewableFunction,
  methodName: string,
  service: ValidationService | undefined,
): void {
  if (!service?.isEnabled()) return;

  const registry = service.getRegistry();
  const named = getValidationMetadata(controller, methodName);
  const schemas: Array<{ schema: unknown; forced?: string }> = named.map(({ schema, options }) => ({
    schema,
    forced: (options as { adapter?: string } | undefined)?.adapter,
  }));
  if (named.length === 0 && service.readsTypes()) {
    const types = Reflect.getMetadata("design:paramtypes", controller.prototype, methodName) as
      Array<unknown> | undefined;
    const parameters = getControllerParameterMetadata(controller)?.[methodName];
    types?.forEach((schema, index) => {
      const from = sourceOfParameter(parameters, index);
      if (from && from.source !== "argument") schemas.push({ schema });
    });
  }

  for (const { schema, forced } of schemas) {
    if (typeof schema !== "function") continue;
    const adapter = forced ? registry.get(forced) : registry.detect(schema);
    if (adapter instanceof ClassValidatorAdapter) {
      adapter.refuseUnappliedRules(schema, `${controller.name}.${methodName}`);
    }
  }
}

/** Types a build records for a parameter that has no class of its own. */
const NO_CLASS: ReadonlySet<unknown> = new Set([Object, String, Number, Boolean, Array, Date]);

const decoratorNames = {
  body: "@validatedBody",
  query: "@validatedQuery",
  params: "@validatedParam",
  headers: "@validatedHeaders",
} as const;

/** The decorator as it is written, or with `schema` put in its place. */
function decoratorCall(parameter: SchemalessParameter, schema?: string): string {
  const { paramName } = parameter;
  const keys = Object.keys(parameter.options ?? {});
  const written = [
    paramName === undefined ? undefined : JSON.stringify(paramName),
    schema,
    // After a name and a schema the decorator takes no options.
    keys.length > 0 && !(schema && paramName)
      ? `{ ${keys.map((key) => `${key}: …`).join(", ")} }`
      : undefined,
  ];
  return `${decoratorNames[parameter.source]}(${written.filter(Boolean).join(", ")})`;
}

/**
 * Warn when a validated decorator names no schema and nothing else says
 * what to check, so the value reaches the handler unvalidated although
 * the decorator's name says otherwise.
 *
 * Everything it needs is known when the route is registered: call it
 * there. It prints once per handler, and in production it returns before
 * it looks at anything.
 *
 * The conditions are those of `ValidationService.validateParameters()`:
 * a parameter's type is read only when the service reads types and no
 * parameter of the handler names a schema, and its rules are applied to
 * what the parameter reads, for `@validatedBody("name")` the whole body.
 *
 * @param controller - The controller class.
 * @param methodName - The handler's method name.
 * @param service - The application's validation service.
 */
export function warnIfNotValidated(
  controller: NewableFunction,
  methodName: string,
  service: ValidationService | undefined,
): void {
  if (!devWarningsEnabled()) return;

  const named = getValidationMetadata(controller, methodName);
  const types = Reflect.getMetadata("design:paramtypes", controller.prototype, methodName) as
    Array<unknown> | undefined;

  const unchecked = getSchemalessParameters(controller, methodName)
    .filter(({ index }) => !named.some((other) => other.index === index))
    .sort((a, b) => a.index - b.index)
    .flatMap((parameter) => {
      const type = types?.[parameter.index] as { name?: string } | undefined;
      const className = type && !NO_CLASS.has(type) ? type.name : undefined;
      const hasRules = detectSchemaType(type) === "class-validator";

      let why: string;
      if (!service?.readsTypes()) {
        why =
          "nothing reads the type of the parameter: this.Middleware.addValidation() is not on, or it has autoDetection: false.";
      } else if (named.length > 0) {
        why = "another parameter of the handler names a schema, and then no type is read.";
      } else if (!types) {
        why =
          "this build emitted no decorator metadata (design:paramtypes), so the parameter's type is unknown. tsx and esbuild never emit it.";
      } else if (!hasRules) {
        why = className
          ? `its type, ${className}, declares no class-validator rules.`
          : "its type is not a class at runtime, as an interface is not, so it has no rules.";
      } else if (parameter.source === "body" && parameter.paramName !== undefined) {
        why = `the rules of a type, here ${className}, are applied to the whole body and not to a part of it.`;
      } else {
        return [];
      }
      if (
        named.length === 0 &&
        (parameter.source === "body" || parameter.source === "query") &&
        service?.getSmartDetector().isEnabled()
      ) {
        why += " Smart detection looks only at fields whose names it knows.";
      }
      return [{ parameter, why, className, hasRules }];
    });
  if (unchecked.length === 0) return;

  // One warning per handler: the request path has nothing to add on its body.
  if (unchecked.some(({ parameter }) => parameter.source === "body")) {
    firstLook(controller, methodName);
  }

  const handler = `${controller.name}.${methodName}`;
  devWarning(
    "EXP3001",
    () => {
      const list = unchecked.map(
        ({ parameter }) => `${decoratorCall(parameter)} (parameter ${parameter.index + 1})`,
      );
      const reasons = [...new Set(unchecked.map(({ why }) => why))];
      const calls = unchecked.map(({ parameter, className, hasRules }) =>
        decoratorCall(parameter, hasRules && className ? className : "YourSchema"),
      );
      const withoutRules = unchecked.filter(({ hasRules }) => !hasRules);
      const plain = [...new Set(withoutRules.flatMap(({ className }) => className ?? []))];
      // A single named value has no class to be checked against.
      const kinds = withoutRules.every(({ parameter }) => parameter.paramName !== undefined)
        ? "a zod or yup schema"
        : "a zod or yup schema, or a class with class-validator rules";
      const yourSchema =
        withoutRules.length > 0
          ? `, where YourSchema is ${kinds}${plain.length > 0 ? ` (${plain.join(", ")} has none)` : ""}`
          : "";
      return {
        summary: `${handler} does not validate ${list.join(" and ")}: no schema is named.`,
        details: {
          why:
            reasons.length === 1
              ? reasons[0]
              : unchecked
                  .map(({ parameter, why }) => `${decoratorCall(parameter)}: ${why}`)
                  .join(" "),
          fix: `name the schema in the decorator: ${calls.join(" and ")}${yourSchema}.`,
        },
      };
    },
    handler,
  );
}
