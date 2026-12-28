/**
 * Events: classes published with `emit()` and handled by classes marked
 * `@onEvent`, as in v4, on an emitter `createApp()` provides. It is in memory:
 * an event a process has not finished handling is lost if it stops, so
 * work that must not be lost belongs on a queue.
 */

import { log } from "@expressots/micro";
import { inject } from "./container.js";
import { adviceFor, fail } from "./option-names.js";
import type { ListenerRecord, ProviderRecord } from "./records.js";
import { listenerRecords, provideScopes } from "./registry.js";
import { token, type Class, type EventClass, type Token } from "./tokens.js";

/**
 * Options of {@link EventEmitter.emit}.
 * @public API
 */
export interface EmitOptions {
  /**
   * Do not wait for the listeners: `emit()` resolves at once, and what is
   * left of them runs on, through `waitUntil` on Workers, in the background on
   * Node. They still start right away, so the work of the first one before its
   * first real wait delays the response, and so does that of the next ones
   * when none before them waits. Failures are reported either way.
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
 *
 * `createApp()` gives it the environment, for what a failure logs, and
 * subscribes the listeners. `pending` has the deferred runs not finished yet,
 * by their number: the runtime's `waitUntil` waits for them after a response.
 * `deferred` is the number the next one gets.
 */
export class EventEmitter {
  declare private readonly environment?: string;
  private readonly listeners = new Map<EventClass, Array<Bound>>();
  readonly pending = new Map<number, Promise<void>>();
  deferred = 0;

  constructor(environment?: string) {
    this.environment = environment;
  }

  subscribe(event: EventClass, listener: Bound): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    list.sort((a, b) => a.priority - b.priority);
    this.listeners.set(event, list);
  }

  /**
   * Run every listener for the event's class, in priority order. A failing
   * listener is reported and the others still run; the promise resolves
   * once all have run, or with `defer` at the first real wait.
   */
  emit(event: object, options?: EmitOptions): Promise<void>;
  emit(event: object, options: EmitOptions = {}): Promise<void> {
    const list = this.listeners.get(event.constructor as EventClass);
    if (list) {
      const run = (async (): Promise<void> => {
        for (const listener of list) {
          try {
            await listener.run(event);
          } catch (error) {
            log(
              this.environment,
              "error",
              `The listener ${listener.name} failed on ${event.constructor.name}; the others still ran`,
              { error },
            );
          }
        }
      })();
      if (!options.defer) return run;
      const number = this.deferred++;
      this.pending.set(
        number,
        run.finally(() => this.pending.delete(number)),
      );
    }
    return Promise.resolve();
  }
}

/**
 * Handles one event class: the class `@onEvent` marks implements it.
 * @public API
 */
export interface EventHandler<E = unknown> {
  handle(event: E): unknown;
}

/**
 * Options of {@link onEvent}.
 * @public API
 */
export interface OnEventOptions {
  /** Lower runs first. Defaults to 0. */
  priority?: number;
}

/**
 * Mark a class as the handler of an event class, as in v4: its `handle()`
 * runs for each event emitted. List the class in a module so the
 * application knows it. It lives once per application, unless a
 * `@provide()` says otherwise, which stops the start (EXP1008).
 *
 * @example
 * ```typescript
 * @onEvent(UserCreated)
 * export class WelcomeEmail implements EventHandler<UserCreated> {
 *   handle(event: UserCreated) { ... }
 * }
 * ```
 * @public API
 */
export function onEvent<E extends EventClass>(
  event: E,
  options: OnEventOptions = {},
) {
  return <T extends Class<EventHandler<InstanceType<E>>>>(
    target: T,
    context?: ClassDecoratorContext<T>,
  ): void => {
    void context;
    const who = `@onEvent() on ${target.name}`;
    checkEvent(event, who);
    // A field or a parent class can hold it too: refused is only a class
    // that shows it nowhere.
    if (
      !target.prototype.handle &&
      Object.getPrototypeOf(target) === Function.prototype &&
      !/\bhandle\b/.test(String(target))
    )
      throw fail("EXP4006", who, "has no handle()", [
        "nothing would answer the event.",
        `Add handle(event: ${event.name}) to ${target.name}.`,
      ]);
    // Decorators below this one run first: a scope they set stays.
    if (!provideScopes.has(target)) provideScopes.set(target, "application");
    const list = listenerRecords.get(target) ?? [];
    list.push(
      Object.freeze({
        event,
        name: target.name,
        priority: options.priority ?? 0,
        provider: target,
        call: (instance: unknown, payload: unknown) =>
          (instance as EventHandler).handle(payload),
      }),
    );
    listenerRecords.set(target, list);
  };
}

type Instances<D> = { [K in keyof D]: D[K] extends Token<infer T> ? T : never };

/**
 * A listener written as data: list it in a module, as an event handler class is.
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
  checkEvent(event, "on()");
  if (typeof handler !== "function")
    throw fail("EXP4006", `on(${event.name})`, "has no handler", [
      "nothing would answer the event.",
      `Write on(${event.name}, {}, (event) => { ... }).`,
    ]);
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

/** Refuse what no emit() could reach. */
function checkEvent(event: unknown, who: string): void {
  if (typeof event !== "function")
    throw fail(
      "EXP4006",
      who,
      "names no event",
      adviceFor(
        event,
        "an event is told by its class.",
        "Pass the event's class, such as OrderPlaced.",
      ),
    );
}
