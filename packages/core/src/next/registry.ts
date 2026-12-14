/**
 * What the decorators record, kept by class, and the data style's builders
 * of the same records. A decorated class and a record built by hand mean
 * the same thing to `createApp()`.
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
import type { Class } from "./tokens.js";

// Standard decorators keep metadata under Symbol.metadata, which Node and
// Bun do not define yet. It has to exist before a decorated class is.
(Symbol as { metadata?: symbol }).metadata ??= Symbol.for("Symbol.metadata");

/** Records of decorated controllers and modules, by class. */
export const controllerRecords = new WeakMap<object, ControllerRecord>();
export const moduleRecords = new WeakMap<object, ModuleRecord>();
/** `@OnEvent` listeners recorded in legacy decorator mode, by class. */
export const listenerRecords = new WeakMap<object, Array<ListenerRecord>>();
/** Scopes set with `@Injectable({ scope })`, by class. */
export const injectableScopes = new WeakMap<object, Scope>();

/** A provider as a module lists it, as a record. */
export function providerRecord(input: ProviderInput): ProviderRecord {
  if (typeof input === "function") {
    return Object.freeze({
      token: input,
      useClass: input,
      scope: injectableScopes.get(input) ?? "application",
    });
  }
  if ("useValue" in input)
    return Object.freeze({ token: input.provide, useValue: input.useValue });
  if ("useClass" in input) {
    return Object.freeze({
      token: input.provide,
      useClass: input.useClass,
      scope:
        input.scope ?? injectableScopes.get(input.useClass) ?? "application",
    });
  }
  return Object.freeze({
    token: input.provide,
    useFactory: input.useFactory,
    scope: input.scope ?? "application",
  });
}

function controllerOf(entry: ControllerRecord | Class): ControllerRecord {
  if (typeof entry !== "function") return entry;
  const record = controllerRecords.get(entry);
  if (!record) {
    throw new TypeError(
      `${entry.name} is listed as a controller but has no @Controller(). Add @Controller("/path") to it.`,
    );
  }
  return record;
}

function moduleOf(entry: ModuleRecord | Class): ModuleRecord {
  if (typeof entry !== "function") return entry;
  const record = moduleRecords.get(entry);
  if (!record) {
    throw new TypeError(
      `${entry.name} is used as a module but has no @Module(). Add @Module({ ... }) to it.`,
    );
  }
  return record;
}

/**
 * What a module lists.
 * @public API
 */
export interface ModuleSpec {
  name?: string;
  controllers?: ReadonlyArray<ControllerRecord | Class>;
  providers?: ReadonlyArray<ProviderInput>;
  imports?: ReadonlyArray<ModuleRecord | Class>;
  /** Data-style event listeners, made with `on()`. */
  listeners?: ReadonlyArray<ListenerRecord>;
}

/**
 * A module written as data. `@Module()` builds the same record.
 * @public API
 */
export function module(
  spec: ModuleSpec,
  source: SourceLocation | undefined = callerLocation(),
): ModuleRecord {
  return Object.freeze({
    name: spec.name ?? "module",
    controllers: Object.freeze((spec.controllers ?? []).map(controllerOf)),
    providers: Object.freeze((spec.providers ?? []).map(providerRecord)),
    imports: Object.freeze((spec.imports ?? []).map(moduleOf)),
    ...(spec.listeners?.length
      ? { listeners: Object.freeze([...spec.listeners]) }
      : {}),
    ...(source ? { source } : {}),
  });
}

/** A root given to `createApp()`: a record, or a class with `@Module()`. */
export function rootModule(root: ModuleRecord | Class): ModuleRecord {
  return moduleOf(root);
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
