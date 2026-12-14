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

/** Builds and keeps an application's instances. */
export class Container {
  private readonly records = new Map<Token, ProviderRecord>();
  private readonly singletons = new Map<Token, unknown>();
  private readonly constructing: Array<Token> = [];
  private readonly edgeKeys = new Set<string>();
  /** Application-scoped instances in the order they were made: dependencies first. */
  readonly created: Array<unknown> = [];
  /** Who needs whom, by name. */
  readonly edges: Array<{ from: string; to: string }> = [];
  /** Providers no module lists, found by `@provide()` when first injected. */
  readonly provided: Array<ProviderRecord> = [];

  constructor(records: Iterable<ProviderRecord>) {
    for (const record of records) this.records.set(record.token, record);
  }

  /**
   * An instance, from outside any creation: `createApp()` asking for an
   * application-scoped one, or a request asking with its frame.
   */
  get<T>(token: Token<T>, frame?: Frame): T {
    return this.resolve(
      token,
      { container: this, owner: "", frame, chain: [] },
      false,
    ) as T;
  }

  /** Replace how a token is made: `createApp()` settling a controller's scope. */
  replace(record: ProviderRecord): void {
    this.records.set(record.token, record);
  }

  /** The record for a token: listed, or bound by `@provide()`. */
  recordOf(token: Token): ProviderRecord | undefined {
    const listed = this.records.get(token);
    if (listed) return listed;
    const found = providedRecord(token);
    if (found) {
      this.records.set(token, found);
      this.provided.push(found);
    }
    return found;
  }

  /** Called by `inject()` and by {@link get}. */
  resolve(token: Token, from: Resolution, optional: boolean): unknown {
    const name = nameOf(token);
    const record = this.recordOf(token);
    if (!record) {
      if (optional) return undefined;
      throw new FrameworkError(
        `${from.owner || "The application"} needs ${name}, but nothing provides it.`,
        "EXP1001",
        {
          ...(from.owner ? { requestedBy: from.owner } : {}),
          dependencyChain: [...from.chain.map((link) => link.name), name],
          fix:
            typeof token === "function"
              ? `Mark ${name} with @provide(), @provideSingleton() or @provideTransient().`
              : `List { provide: ${name}, useValue } (or useClass, useFactory) in a module.`,
        },
      );
    }
    if (from.owner && from.owner !== name) this.edge(from.owner, name);
    const scope = scopeOf(record);

    if (scope === "request") {
      if (!from.frame) {
        // Rule 4: an instance made once per application cannot hold one made per request.
        const holder =
          [...from.chain].reverse().find((link) => link.scope !== "transient")
            ?.name ?? from.owner;
        throw new FrameworkError(
          `${holder} is created once per application but injects ${name}, which is created per request.`,
          "EXP1003",
          {
            dependencyChain: [...from.chain.map((link) => link.name), name],
            fix: `Make ${holder} per request too (@provide(), or { scope: "request" } on a controller), make ${name} @provideSingleton(), or pass the value as an argument.`,
          },
        );
      }
      if (from.frame.has(token)) return from.frame.get(token);
      const instance = this.make(record, name, scope, from, from.frame);
      from.frame.set(token, instance);
      return instance;
    }
    if (scope === "application") {
      if (this.singletons.has(token)) return this.singletons.get(token);
      // Made outside any request, so nothing it needs can be per request.
      const instance = this.make(record, name, scope, from, undefined);
      this.singletons.set(token, instance);
      this.created.push(instance);
      return instance;
    }
    return this.make(record, name, scope, from, from.frame);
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
      const names = [...from.chain.map((link) => link.name), name];
      const loop = names.slice(names.indexOf(name));
      const [first, ...rest] = loop;
      throw new FrameworkError(
        `${first} needs ${rest.join(", which needs ")}.`,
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

  private edge(from: string, to: string): void {
    const key = `${from}\u0000${to}`;
    if (this.edgeKeys.has(key)) return;
    this.edgeKeys.add(key);
    this.edges.push({ from, to });
  }
}
