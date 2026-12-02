// Development warnings raised on the request path.
//
// Each reports a case where the request is served and the framework did
// less than the handler's source says. They print once, outside
// production, through `devWarning` in `@expressots/core`.

import type { Request } from "express";
import { devWarning } from "@expressots/core";
import { PARAMETER_TYPE } from "./constants.js";
import type { NewableFunction, ParameterMetadata } from "./interfaces.js";
import { getControllerParameterMetadata } from "./utils.js";

/** Handlers already looked at by {@link warnIfBodyTypeUnknown}, by class. */
const checkedHandlers = new WeakMap<object, Set<string>>();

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
  let methods = checkedHandlers.get(controller);
  if (!methods) {
    methods = new Set();
    checkedHandlers.set(controller, methods);
  }
  if (methods.has(methodName)) return;
  methods.add(methodName);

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
