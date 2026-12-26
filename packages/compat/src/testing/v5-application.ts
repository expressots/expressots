/**
 * What `createTestApp()` knows of a v5 application, by shape. This package
 * cannot import v5's own types: until 5.0, `@expressots/core` depends on it,
 * and the other way round would be a cycle. With 5.0 these become
 * `import type { App, TypedToken } from "@expressots/core-v5"`.
 */

/**
 * An application from v5's `createApp()`.
 * @public API
 */
export interface V5App {
  readonly handler: (
    request: Request,
    env?: never,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    context?: any,
  ) => Response | Promise<Response>;
  routes(): Array<{ method: string; path: string }>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * A token from v5's `token()`.
 * @public API
 */
export interface V5Token<T> {
  readonly name: string;
  /** Never set: it only carries `T`. */
  readonly __type?: T;
  /** Never set either: a class has a name too, and is no token. */
  readonly call?: never;
}

/** What a v5 application registers a provider as: a class or a token. */
export type V5Id<T = unknown> = (abstract new () => T) | V5Token<T>;

/** A provider as `createApp()`'s `overrides` take it. */
export type V5Override = { provide: V5Id } & (
  | { useValue: unknown }
  | { useFactory: () => unknown; scope: "application" }
  | { useClass: new () => unknown; scope: "application" }
);

/** The parts of v5's container that a test application reads. */
interface V5Container {
  get<T>(id: V5Id<T>, frame: Map<unknown, unknown>): T;
  resolve(
    id: V5Id,
    context: {
      container: V5Container;
      owner: string;
      frame: Map<unknown, unknown>;
      chain: Array<never>;
    },
    optional: boolean,
  ): unknown;
  records: ReadonlyMap<unknown, unknown>;
}

/** What `createApp()` leaves on an application for `createTestApp()`. */
export interface V5Parts {
  container: V5Container;
  createApp(root: unknown, options: V5Options): V5App;
  root: unknown;
  options: V5Options;
}

interface V5Options {
  overrides?: ReadonlyArray<V5Override>;
}
