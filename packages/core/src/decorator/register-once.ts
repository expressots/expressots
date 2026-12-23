import * as INJECT_METADATA from "../di/constants/metadata_keys.js";
import {
  FrameworkError,
  type FrameworkErrorDetails,
} from "../diagnostics/framework-error.js";

/** The decorator that registered a class, as it is written in the code. */
const REGISTERED_BY = "expressots:registered-by";

/** Starts the name of the one decorator that is never the one to remove. */
const CONTROLLER = "@controller(";

/**
 * How a decorator reads in the code: `@provide(UserService)`.
 *
 * @param decorator - Its name, without the `@`.
 * @param identifier - What it was given.
 * @internal
 */
export function writtenAs(decorator: string, identifier: unknown): string {
  const text =
    typeof identifier === "function"
      ? identifier.name
      : typeof identifier === "string"
        ? JSON.stringify(identifier)
        : String(identifier);
  return `@${decorator}(${text})`;
}

/**
 * Note that a decorator registers a class with the container, and stop
 * when another one already has. Two registrations can ask for different
 * scopes, and nothing in the code would say which one counts.
 *
 * @param target - The class.
 * @param decorator - The decorator, as it is written in the code.
 * @throws FrameworkError EXP4009, naming both decorators and the one to
 *   remove.
 * @internal Called by the decorators of core and of the adapters.
 */
export function registerOnce(target: NewableFunction, decorator: string): void {
  if (!Reflect.hasOwnMetadata(INJECT_METADATA.PARAM_TYPES, target)) {
    Reflect.defineMetadata(REGISTERED_BY, decorator, target);
    return;
  }
  // Nothing noted: `@injectable()` alone made the class injectable.
  const earlier: string =
    Reflect.getOwnMetadata(REGISTERED_BY, target) ?? "@injectable()";
  throw new FrameworkError(
    `${target.name} is registered twice, by ${earlier} and by ${decorator}.`,
    "EXP4009",
    { requestedBy: target.name, ...whatToRemove(target, earlier, decorator) },
  );
}

function whatToRemove(
  target: NewableFunction,
  earlier: string,
  later: string,
): FrameworkErrorDetails {
  const [kept, extra] =
    later.startsWith(CONTROLLER) || earlier === "@injectable()"
      ? [later, earlier]
      : [earlier, later];

  if (extra === "@injectable()") {
    return { fix: `remove ${extra}: ${kept} registers the class.` };
  }
  const why = "one class has one registration, which decides its scope.";
  if (!kept.startsWith(CONTROLLER)) {
    return {
      why,
      fix: `keep the one with the scope you want and remove the other. For a second token, bind it: container.bind(TOKEN).toService(${target.name}).`,
    };
  }
  if (extra.startsWith(CONTROLLER)) {
    return { why, fix: "keep one of them, with one path." };
  }
  const scope = /^@provide(Singleton|Transient)\(/.exec(extra)?.[1];
  return {
    why,
    fix:
      `remove ${extra}: @controller() registers it.` +
      (scope
        ? ` For its scope write CreateModule([${target.name}], Scope.${scope}).`
        : ""),
  };
}
