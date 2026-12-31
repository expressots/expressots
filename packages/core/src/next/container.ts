/**
 * The container: one instance per application by default, built once by
 * `createApp()`, so a request costs no container work unless its route
 * asked for request scope. Dependencies come from `inject()`, called in a
 * field or the constructor of something the container creates.
 */

import { adviceFor, cannotTake, fail, madeOnce } from "./option-names.js";
import type { ProviderRecord, Scope } from "./records.js";
import { provideAliases, provideScopes, providerRecord } from "./registry.js";
import { nameOf, type Class, type Token } from "./tokens.js";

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
  chain: ReadonlyArray<{ name: string; scope: Scope; token: Token }>;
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
    throw fail("EXP1005", `inject(${nameOf(token)})`, "cannot work here", [
      "it was called outside the application.",
      "Call it in a field or the constructor of a provider or controller.",
    ]);
  }
  return active.container.resolve(token, active, options.optional === true) as
    T | undefined;
}

/** The names that led to a token, outermost first, and its own. */
function pathTo(from: Resolution, name: string): Array<string> {
  return [...from.chain.map((link) => link.name), name];
}

/**
 * Builds and keeps an application's instances. (Its members are described
 * here because an unminified bundle ships comments inside a class.)
 *
 * - `singletons`: application-scoped instances by token, in the order they
 *   were made, dependencies first.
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
  readonly records = new Map<Token, ProviderRecord>();
  readonly singletons = new Map<Token, unknown>();
  readonly edges = new Map<string, { from: string; to: string }>();
  readonly provided: Array<ProviderRecord> = [];

  get<T>(token: Token<T>, frame?: Frame): T {
    return this.resolve(token, {
      container: this,
      owner: "",
      frame,
      chain: [],
    }) as T;
  }

  resolve(token: Token, from: Resolution, optional?: boolean): unknown {
    const name = nameOf(token);
    const { owner } = from;
    let record = this.records.get(token);
    if (!record) {
      // Listed nowhere: a class marked with `@provide()` or a sibling, or the
      // class bound to the token with `@provide(token)`. This is v4's
      // auto-binding: a provider needs no module to list it.
      const cls =
        provideAliases.get(token) ??
        (provideScopes.has(token) && (token as Class));
      if (!cls) {
        if (optional && token) return undefined;
        throw fail(
          "EXP1001",
          owner || "createApp()",
          `needs ${name}`,
          adviceFor(
            token,
            "nothing provides it.",
            // The decorator is no answer for an abstract class: it would be
            // created itself, without the methods it leaves open.
            `Mark a class that is not abstract with @provideSingleton(), or list { provide: ${name}, useClass or useValue } in a module.`,
          ),
          pathTo(from, name),
        );
      }
      record = providerRecord({ provide: token, useClass: cls });
      this.records.set(token, record);
      this.provided.push(record);
    }
    // A repeat keeps its first place in the order.
    if (owner && owner !== name)
      this.edges.set(`${owner}\u0000${name}`, { from: owner, to: name });
    const { scope } = record;
    // Plain JavaScript can list a function that is no class, or no way at all.
    const { useClass, useFactory } = record as {
      useClass?: new () => unknown;
      useFactory?: () => unknown;
    };
    if (!("useValue" in record || useClass?.prototype || useFactory))
      throw fail(
        "useClass" in record ? "EXP4006" : "EXP1016",
        owner || "createApp()",
        cannotTake(token),
        adviceFor(
          "useClass" in record ? useClass : token,
          "it has no class.",
          "Pass an object or a class, useValue or useFactory.",
        ),
      );
    if (scope === "request" && !from.frame) {
      // Rule 4: an instance made once per application cannot hold one made per request.
      const holder =
        from.chain.filter((link) => link.scope !== "transient").pop()?.name ??
        // A guard, an interceptor or the authenticator, listed per request.
        (owner || "createApp()");
      throw fail(
        "EXP1003",
        holder,
        `injects ${name}, which is created per request`,
        [
          "one serves every request.",
          madeOnce(name, ", or pass it as an argument"),
        ],
        pathTo(from, name),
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
    let instance: unknown;
    if ("useValue" in record) instance = record.useValue;
    else {
      const first = from.chain.findIndex((link) => link.token === token);
      if (first >= 0) {
        const loop = pathTo(from, name).slice(first);
        throw fail(
          "EXP1004",
          loop[0],
          `needs ${loop.slice(1).join(", which needs ")}`,
          ["each waits for the next.", "Move what both need into a third."],
          loop,
        );
      }
      const previous = active;
      // One made for the application is made outside any request, so
      // nothing it needs can be per request.
      active = {
        container: this,
        owner: name,
        frame: lasting ? undefined : from.frame,
        chain: [...from.chain, { name, scope, token }],
      };
      try {
        instance = useClass
          ? new useClass()
          : (record as { useFactory(): unknown }).useFactory();
      } finally {
        active = previous;
      }
    }
    kept?.set(token, instance);
    return instance;
  }
}
