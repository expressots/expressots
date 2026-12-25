/**
 * What the decorators record, kept by class, and the modules that group
 * them. A decorated class and a record built as data mean the same thing
 * to `createApp()`.
 */

import type {
  ControllerRecord,
  ListenerRecord,
  ModuleRecord,
  ProviderInput,
  ProviderRecord,
  Scope,
  SourceLocation,
} from "./records.js";
import type { Class, Token } from "./tokens.js";

// Standard decorators keep metadata under Symbol.metadata, which Node and
// Bun do not define yet. It has to exist before a decorated class is.
(Symbol as { metadata?: symbol }).metadata ??= Symbol.for("Symbol.metadata");

/** Records of decorated controllers, by class. */
export const controllerRecords = new WeakMap<object, ControllerRecord>();
/** Controllers whose scope was not given: `createApp()` works it out. */
export const inferredScope = new WeakSet<ControllerRecord>();
/** `@onEvent` listeners, by class. */
export const listenerRecords = new WeakMap<object, Array<ListenerRecord>>();
/** Scopes set with `@provide()` and its siblings, by class. */
export const provideScopes = new WeakMap<object, Scope>();
/** Classes bound by `@provide(token)` to a token other than themselves. */
export const provideAliases = new Map<Token, Class>();

/**
 * A provider as a module lists it, as a record. A class listed without
 * `@provide()` is provided as `@provide()` would: once per request.
 */
export function providerRecord(input: ProviderInput): ProviderRecord {
  if (typeof input === "function") input = { provide: input, useClass: input };
  const token = input.provide;
  return Object.freeze(
    "useValue" in input
      ? { token, useValue: input.useValue, scope: "application" }
      : "useClass" in input
        ? {
            token,
            useClass: input.useClass,
            scope:
              input.scope ?? provideScopes.get(input.useClass) ?? "request",
          }
        : {
            token,
            useFactory: input.useFactory,
            scope: input.scope ?? "request",
          },
  );
}

/**
 * What a module lists: controllers (classes with `@controller`, or records
 * from `defineController`), providers (classes, or the object forms),
 * event handlers (classes with `@onEvent`), and listeners from `on()`.
 * @public API
 */
export type ModuleEntry =
  Class | ControllerRecord | ListenerRecord | Exclude<ProviderInput, Class>;

/**
 * Options of {@link createModule}.
 * @public API
 */
export interface ModuleOptions {
  /** The name `describe()` and Studio show. Defaults from the file: `user.module.ts` is `UserModule`. */
  name?: string;
}

/** `src/users/user.module.ts` gives `UserModule`; another file, its own name. */
export function moduleNameOf(source: SourceLocation | undefined): string {
  if (!source) return "module";
  const stem = source.file.replace(/^.*\/|\.[cm]?[jt]sx?$/gs, "");
  return /.\.module$/.test(stem)
    ? stem.replace(/(?:^|[-_.])[-_.]*(.)/g, (_, first: string) =>
        first.toUpperCase(),
      )
    : stem || "module";
}

/**
 * A module: the controllers it serves, and the providers and event
 * handlers it brings. A provider marked with `@provide()` needs no module
 * to list it; an event handler does, so the application knows it.
 *
 * @example
 * ```typescript
 * export const UserModule = createModule([UserController, UserCreatedHandler]);
 * ```
 * @public API
 */
export function createModule(
  entries: ReadonlyArray<ModuleEntry>,
  options: ModuleOptions = {},
): ModuleRecord {
  const source = callerLocation();
  const controllers: Array<ControllerRecord> = [];
  const providers: Array<ProviderRecord> = [];
  const listeners: Array<ListenerRecord> = [];
  for (const listed of entries) {
    // A decorated controller is the record its decorator made.
    const entry = controllerRecords.get(listed) ?? listed;
    if (typeof entry === "function" || "provide" in entry)
      providers.push(providerRecord(entry));
    else if ("routes" in entry && "prefix" in entry && "provider" in entry)
      controllers.push(entry);
    else if ("event" in entry && "call" in entry) listeners.push(entry);
    else {
      throw new TypeError(
        "createModule() lists controllers, providers, event handlers and on() listeners; this entry is none of them.",
      );
    }
  }
  return Object.freeze({
    name: options.name ?? moduleNameOf(source),
    controllers: Object.freeze(controllers),
    providers: Object.freeze(providers),
    imports: Object.freeze([]),
    listeners: Object.freeze(listeners),
    source,
  });
}

/**
 * One module made of several: what `createApp()` does with a list.
 * @public API
 */
export function combineModules(
  ...modules: ReadonlyArray<ModuleRecord>
): ModuleRecord {
  return Object.freeze({
    name: `combineModules(${modules.map((record) => record.name).join(", ")})`,
    controllers: Object.freeze([]),
    providers: Object.freeze([]),
    imports: Object.freeze(modules),
  });
}

// Both read a line whose slashes are "/". This package's own frames, never a
// test file that sits beside them.
const OWN_FRAME = /\/core\/(?:src|lib\/\w+)\/next\/(?!.*\.spec\.)/;
// `at name (file:1:2)`, or `at file:1:2` for a call outside any function. The
// file is a path, with a drive letter on Windows, or a URL. Nothing of
// `node:internal/...` matches.
const FRAME =
  /at (?:.+? \((?=.*\)$)|async )?(?:.*:\/\/(?:\/(?=\w:))?)?((?:\w:)?[^:]+):(\d+):/;

/**
 * The file and line that called into this package, from a stack trace
 * taken once, when a class or record is defined. The file is relative to the
 * working directory when it is inside, and has "/" on every system.
 * `undefined` where no stack is kept.
 */
export function callerLocation(): SourceLocation | undefined {
  const { process } = globalThis as { process?: { cwd?: () => string } };
  // On Windows a file URL has "/", and a path and `cwd()` have "\".
  const [cwd, stack] = [`${process?.cwd?.()}/`, `${new Error().stack}`].map(
    (text) => text.replace(/\\/g, "/"),
  );
  for (const line of stack.split("\n")) {
    const [, file, at] = (!OWN_FRAME.test(line) && FRAME.exec(line)) || [];
    if (file)
      return {
        file: file.startsWith(cwd) ? file.slice(cwd.length) : file,
        line: +at,
      };
  }
}
