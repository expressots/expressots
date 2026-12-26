/**
 * Tokens: what a provider is provided as and what `inject()` asks for.
 */

const TOKEN = Symbol.for("expressots.next.token");

/**
 * A class the container can create: one whose constructor takes no
 * arguments, since dependencies come from `inject()`.
 * @public API
 */
export type Class<T = unknown> = abstract new () => T;

/**
 * A token for a value or an interface, made with {@link token}. It carries
 * its type, so `inject(API_KEY)` needs no cast.
 * @public API
 */
export interface TypedToken<T> {
  readonly name: string;
  readonly [TOKEN]: true;
  /** Never set: it only carries `T`. */
  readonly __type?: T;
}

/**
 * What a provider is registered as: a class, or a {@link TypedToken}.
 * @public API
 */
export type Token<T = unknown> = Class<T> | TypedToken<T>;

/**
 * Make a typed token for a value or an interface.
 *
 * @example
 * ```typescript
 * export const API_KEY = token<string>("API_KEY");
 * // providers: [{ provide: API_KEY, useValue: process.env.API_KEY }]
 * // private readonly key = inject(API_KEY); // string
 * ```
 * @public API
 */
export function token<T>(name: string): TypedToken<T> {
  return Object.freeze({ name, [TOKEN]: true as const });
}

/** The name a token, a guard or any other part goes by in messages and in the data API. */
export function nameOf(part: object | undefined): string {
  // An import cycle leaves a name without its value.
  return part
    ? (part as { name?: string }).name || "(anonymous)"
    : "an import not loaded yet";
}

/**
 * An event's class: any class, whatever its constructor takes, since the
 * application creates events itself and the container never does.
 * @public API
 */
export type EventClass<T extends object = object> = abstract new (
  ...args: Array<never>
) => T;
