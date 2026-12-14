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
 * The record for a token nobody lists: a class marked with `@provide()` or
 * a sibling, or the class bound to it with `@provide(token)`. This is v4's
 * auto-binding: a provider needs no module to list it.
 */
export function providedRecord(token: Token): ProviderRecord | undefined {
  const cls =
    provideAliases.get(token) ??
    (typeof token === "function" && provideScopes.has(token)
      ? (token as Class)
      : undefined);
  if (!cls) return undefined;
  return Object.freeze({
    token,
    useClass: cls,
    scope: provideScopes.get(cls) ?? "request",
  });
}

/**
 * A provider as a module lists it, as a record. A class listed without
 * `@provide()` is provided as `@provide()` would: once per request.
 */
export function providerRecord(input: ProviderInput): ProviderRecord {
  if (typeof input === "function") {
    return Object.freeze({
      token: input,
      useClass: input,
      scope: provideScopes.get(input) ?? "request",
    });
  }
  if ("useValue" in input)
    return Object.freeze({ token: input.provide, useValue: input.useValue });
  if ("useClass" in input) {
    return Object.freeze({
      token: input.provide,
      useClass: input.useClass,
      scope: input.scope ?? provideScopes.get(input.useClass) ?? "request",
    });
  }
  return Object.freeze({
    token: input.provide,
    useFactory: input.useFactory,
    scope: input.scope ?? "request",
  });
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

function isControllerRecord(entry: object): entry is ControllerRecord {
  return "routes" in entry && "prefix" in entry && "provider" in entry;
}

function isListenerRecord(entry: object): entry is ListenerRecord {
  return "event" in entry && "call" in entry;
}

/** `src/users/user.module.ts` gives `UserModule`; another file, its own name. */
export function moduleNameOf(source: SourceLocation | undefined): string {
  if (!source) return "module";
  const base = source.file.split(/[\\/]/).pop() ?? "";
  const stem = base.replace(/\.[cm]?[jt]sx?$/, "");
  const match = /^(.+)\.module$/.exec(stem);
  if (!match) return stem || "module";
  const words = match[1].split(/[-_.]/).filter(Boolean);
  return `${words.map((word) => word[0].toUpperCase() + word.slice(1)).join("")}Module`;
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
  for (const entry of entries) {
    if (typeof entry === "function") {
      const record = controllerRecords.get(entry);
      if (record) controllers.push(record);
      else providers.push(providerRecord(entry));
    } else if (isControllerRecord(entry)) controllers.push(entry);
    else if (isListenerRecord(entry)) listeners.push(entry);
    else if ("provide" in entry) providers.push(providerRecord(entry));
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
    ...(listeners.length ? { listeners: Object.freeze(listeners) } : {}),
    ...(source ? { source } : {}),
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
    imports: Object.freeze([...modules]),
  });
}

const OWN_FRAME = /[\\/]core[\\/](?:src|lib[\\/](?:cjs|esm))[\\/]next[\\/]/;
const FRAME = /\(?((?:file:\/\/)?(?:[A-Za-z]:)?[^():]+):(\d+):\d+\)?\s*$/;

/**
 * The file and line that called into this package, from a stack trace
 * taken once, when a class or record is defined. `undefined` where no
 * stack is kept.
 */
export function callerLocation(): SourceLocation | undefined {
  const stack = new Error().stack;
  if (!stack) return undefined;
  for (const line of stack.split("\n").slice(1)) {
    // This package's own frames, never a test file that sits beside them.
    if (
      (OWN_FRAME.test(line) && !/\.spec\.ts:/.test(line)) ||
      line.includes("node:internal")
    )
      continue;
    const match = FRAME.exec(line);
    if (!match) continue;
    let file = match[1].replace(/^file:\/\//, "");
    const cwd = (
      globalThis as { process?: { cwd?: () => string } }
    ).process?.cwd?.();
    if (cwd && file.startsWith(cwd)) file = file.slice(cwd.length + 1);
    return { file, line: Number(match[2]) };
  }
  return undefined;
}
