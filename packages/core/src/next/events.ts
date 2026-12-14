/**
 * Events: classes published with `emit()` and handled by `@OnEvent`
 * methods, as in v4, on an emitter `createApp()` provides. It is in memory:
 * an event a process has not finished handling is lost if it stops, so
 * work that must not be lost belongs on a queue.
 */

import { inject } from "./container.js";
import type { ListenerRecord, ProviderRecord } from "./records.js";
import { listenerRecords } from "./registry.js";
import { token, type Class, type EventClass, type Token } from "./tokens.js";

/**
 * Options of {@link EventEmitter.emit}.
 * @public API
 */
export interface EmitOptions {
  /**
   * Run the listeners after the response instead of before `emit()`
   * resolves: through `waitUntil` on Workers, in the background on Node.
   * Failures are reported either way.
   */
  defer?: boolean;
}

/** A listener bound to what it runs on. */
interface Bound {
  readonly name: string;
  readonly priority: number;
  readonly run: (event: unknown) => unknown;
}

/**
 * Publishes events to their listeners. Get it with `inject(EventEmitter)`.
 * @public API
 */
export class EventEmitter {
  private readonly listeners = new Map<EventClass, Array<Bound>>();
  /** Deferred runs not finished yet, handed to the runtime's `waitUntil` after a response. */
  readonly pending = new Set<Promise<void>>();

  /** @internal Subscribe a listener; `createApp()` does it at start. */
  subscribe(event: EventClass, listener: Bound): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    list.sort((a, b) => a.priority - b.priority);
    this.listeners.set(event, list);
  }

  /**
   * Run every listener for the event's class, in priority order. A failing
   * listener is reported and the others still run; the promise resolves
   * once all have run, or at once with `defer`.
   */
  emit(event: object, options: EmitOptions = {}): Promise<void> {
    const list = this.listeners.get(event.constructor as EventClass);
    if (!list || list.length === 0) return Promise.resolve();
    const run = async (): Promise<void> => {
      for (const listener of list) {
        try {
          await listener.run(event);
        } catch (error) {
          console.error(
            `[expressots] The listener ${listener.name} failed on ${event.constructor.name}; the others still ran.`,
            error,
          );
        }
      }
    };
    if (!options.defer) return run();
    const running = run().finally(() => this.pending.delete(running));
    this.pending.add(running);
    return Promise.resolve();
  }
}

/**
 * Options of {@link OnEvent}.
 * @public API
 */
export interface OnEventOptions {
  /** Lower runs first. Defaults to 0. */
  priority?: number;
}

const LISTENERS = Symbol.for("expressots.next.listeners");

interface PendingListener {
  method: string;
  event: EventClass;
  priority: number;
}

function isContext(value: unknown): value is {
  kind: string;
  name?: unknown;
  metadata?: Record<PropertyKey, unknown>;
} {
  return typeof value === "object" && value !== null && "kind" in value;
}

/**
 * Mark a provider's method as a listener for an event class. The provider
 * must live once per application.
 * @public API
 */
export function OnEvent<E extends EventClass>(
  event: E,
  options: OnEventOptions = {},
) {
  return (value: unknown, context: unknown, descriptor?: unknown): void => {
    void descriptor;
    const entry = { event, priority: options.priority ?? 0 };
    if (isContext(context)) {
      // Standard mode: kept in the class's metadata, read by createApp().
      const metadata = (context.metadata ?? {}) as Record<PropertyKey, unknown>;
      if (!Object.prototype.hasOwnProperty.call(metadata, LISTENERS)) {
        metadata[LISTENERS] = [
          ...((metadata[LISTENERS] as Array<PendingListener> | undefined) ??
            []),
        ];
      }
      (metadata[LISTENERS] as Array<PendingListener>).push({
        method: String(context.name),
        ...entry,
      });
      return;
    }
    // Legacy mode: `value` is the prototype.
    const owner = (value as { constructor: object }).constructor;
    const list = listenerRecords.get(owner) ?? [];
    list.push(
      listenerOf(owner as Class, String(context), entry.event, entry.priority),
    );
    listenerRecords.set(owner, list);
  };
}

function listenerOf(
  owner: Class,
  method: string,
  event: EventClass,
  priority: number,
): ListenerRecord {
  return Object.freeze({
    event,
    name: `${owner.name}.${method}`,
    priority,
    provider: owner,
    call: (target: unknown, payload: unknown) =>
      (target as Record<string, (event: unknown) => unknown>)[method](payload),
  });
}

/** The `@OnEvent` listeners a class declares, in either decorator mode. */
export function listenersOf(owner: Class): ReadonlyArray<ListenerRecord> {
  const legacy = listenerRecords.get(owner) ?? [];
  const metadata = (
    owner as unknown as Record<symbol, Record<PropertyKey, unknown> | undefined>
  )[(Symbol as { metadata?: symbol }).metadata as symbol];
  const standard = (
    (metadata?.[LISTENERS] as Array<PendingListener> | undefined) ?? []
  ).map((entry) =>
    listenerOf(owner, entry.method, entry.event, entry.priority),
  );
  return [...legacy, ...standard];
}

type Instances<D> = { [K in keyof D]: D[K] extends Token<infer T> ? T : never };

/**
 * A listener written as data, for `module({ listeners })`.
 *
 * @example
 * ```typescript
 * on(UserCreated, { deps: { mailer: Mailer } }, (event, { mailer }) => mailer.welcome(event.email));
 * ```
 * @public API
 */
export function on<
  E extends EventClass,
  D extends Record<string, Token> = Record<string, never>,
>(
  event: E,
  spec: { name?: string; deps?: D; priority?: number },
  handler: (event: InstanceType<E>, deps: Instances<D>) => unknown,
): ListenerRecord {
  const name = spec.name ?? `on(${event.name})`;
  const deps = Object.entries(spec.deps ?? {}) as Array<[string, Token]>;
  const provider: ProviderRecord = Object.freeze({
    token: token(name),
    useFactory: () =>
      Object.fromEntries(deps.map(([key, dep]) => [key, inject(dep)])),
    scope: "application",
  });
  return Object.freeze({
    event,
    name,
    priority: spec.priority ?? 0,
    deps: provider,
    call: (target: unknown, payload: unknown) =>
      handler(payload as InstanceType<E>, target as Instances<D>),
  });
}
