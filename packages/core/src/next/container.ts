/**
 * The container: one instance per application by default, built once by
 * `createApp()`, so a request costs no container work unless its route
 * asked for request scope. Dependencies come from `inject()`, called in a
 * field or the constructor of something the container creates.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";
import type { ProviderRecord, Scope } from "./records.js";
import { providedRecord } from "./registry.js";
import { nameOf, type Token } from "./tokens.js";

/** One request's instances of its request-scoped providers. */
export type Frame = Map<Token, unknown>;

/** Who is being created, and on behalf of whom. */
interface Resolution {
  container: Container;
  /** The class or factory being created; "" at the top. */
  owner: string;
  /** The request's instances, when there is a request. */
  frame: Frame | undefined;
  /** What led here, outermost first, with each one's scope. */
  chain: ReadonlyArray<{ name: string; scope: Scope }>;
}

let active: Resolution | undefined;

/**
 * Options of {@link inject}.
 * @public API
 */
export interface InjectOptions {
  /** Give `undefined` when nothing provides the token, rather than stopping the start. */
  optional?: boolean;
}

/**
 * Ask for a dependency, in a field or the constructor of a provider or
 * controller that the application creates.
 *
 * @example
 * ```typescript
 * @provideSingleton()
 * export class CreateUserUseCase {
 *   private readonly users = inject(UserRepository);
 * }
 * ```
 * @public API
 */
export function inject<T>(token: Token<T>): T;
export function inject<T>(
  token: Token<T>,
  options: InjectOptions & { optional: true },
): T | undefined;
export function inject<T>(
  token: Token<T>,
  options: InjectOptions = {},
): T | undefined {
  if (!active) {
    throw new FrameworkError(
      `inject(${nameOf(token)}) was called outside the application.`,
      "EXP1005",
      {
        fix: "Call inject() in a field or the constructor of a provider or controller, which createApp() creates.",
      },
    );
  }
  return active.container.resolve(token, active, options.optional === true) as
    T | undefined;
}

/** The scope a provider record lives in. */
export function scopeOf(record: ProviderRecord): Scope {
  return "useValue" in record ? "application" : record.scope;
}

/** The names that led to a token, outermost first, and its own. */
function pathTo(from: Resolution, name: string): Array<string> {
  return [...from.chain.map((link) => link.name), name];
}

/**
 * Builds and keeps an application's instances. (Its members are described
 * here because an unminified bundle ships comments inside a class.)
 *
 * - `created`: application-scoped instances in the order they were made,
 *   dependencies first.
 * - `edges`: who needs whom, by name.
 * - `provided`: providers no module lists, found by `@provide()` when first
 *   injected.
 * - `get()`: an instance, from outside any creation: `createApp()` asking for
 *   an application-scoped one, or a request asking with its frame.
 * - `replace()`: change how a token is made, when `createApp()` settles a
 *   controller's scope.
 * - `resolve()`: called by `inject()` and by `get()`.
 */
export class Container {
  private readonly records = new Map<Token, ProviderRecord>();
  private readonly singletons = new Map<Token, unknown>();
  private readonly constructing: Array<Token> = [];
  readonly created: Array<unknown> = [];
  readonly edges = new Map<string, { from: string; to: string }>();
  readonly provided: Array<ProviderRecord> = [];

  constructor(records: Iterable<ProviderRecord>) {
    for (const record of records) this.records.set(record.token, record);
  }

  get<T>(token: Token<T>, frame?: Frame): T {
    return this.resolve(
      token,
      { container: this, owner: "", frame, chain: [] },
      false,
    ) as T;
  }

  replace(record: ProviderRecord): void {
    this.records.set(record.token, record);
  }

  resolve(token: Token, from: Resolution, optional: boolean): unknown {
    const name = nameOf(token);
    let record = this.records.get(token);
    if (!record) {
      // Listed nowhere: bound by `@provide()`, perhaps.
      record = providedRecord(token);
      if (record) {
        this.records.set(token, record);
        this.provided.push(record);
      }
    }
    if (!record) {
      if (optional) return undefined;
      throw new FrameworkError(
        `${from.owner || "The application"} needs ${name}, but nothing provides it.`,
        "EXP1001",
        {
          ...(from.owner ? { requestedBy: from.owner } : {}),
          dependencyChain: pathTo(from, name),
          fix:
            typeof token === "function"
              ? `Mark ${name} with @provide(), @provideSingleton() or @provideTransient().`
              : `List { provide: ${name}, useValue } (or useClass, useFactory) in a module.`,
        },
      );
    }
    if (from.owner && from.owner !== name) {
      const key = `${from.owner}\u0000${name}`;
      if (!this.edges.has(key))
        this.edges.set(key, { from: from.owner, to: name });
    }
    const scope = scopeOf(record);
    if (scope === "request" && !from.frame) {
      // Rule 4: an instance made once per application cannot hold one made per request.
      const holder =
        [...from.chain].reverse().find((link) => link.scope !== "transient")
          ?.name ?? from.owner;
      throw new FrameworkError(
        `${holder} is created once per application but injects ${name}, which is created per request.`,
        "EXP1003",
        {
          dependencyChain: pathTo(from, name),
          fix: `Make ${holder} per request too (@provide(), or { scope: "request" } on a controller), make ${name} @provideSingleton(), or pass the value as an argument.`,
        },
      );
    }

    // Where an instance is kept: a transient one is not.
    const lasting = scope === "application";
    const kept = lasting
      ? this.singletons
      : scope === "request"
        ? from.frame
        : undefined;
    if (kept?.has(token)) return kept.get(token);
    // One made for the application is made outside any request, so nothing
    // it needs can be per request.
    const instance = this.make(
      record,
      name,
      scope,
      from,
      lasting ? undefined : from.frame,
    );
    kept?.set(token, instance);
    if (lasting) this.created.push(instance);
    return instance;
  }

  private make(
    record: ProviderRecord,
    name: string,
    scope: Scope,
    from: Resolution,
    frame: Frame | undefined,
  ): unknown {
    if ("useValue" in record) return record.useValue;
    if (this.constructing.includes(record.token)) {
      const names = pathTo(from, name);
      const loop = names.slice(names.indexOf(name));
      throw new FrameworkError(
        `${loop[0]} needs ${loop.slice(1).join(", which needs ")}.`,
        "EXP1004",
        {
          dependencyChain: loop,
          fix: "Move what they share into a third provider, or pass one of them as an argument.",
        },
      );
    }
    this.constructing.push(record.token);
    const previous = active;
    active = {
      container: this,
      owner: name,
      frame,
      chain: [...from.chain, { name, scope }],
    };
    try {
      return "useClass" in record
        ? new (record.useClass as new () => unknown)()
        : record.useFactory();
    } finally {
      active = previous;
      this.constructing.pop();
    }
  }
}
