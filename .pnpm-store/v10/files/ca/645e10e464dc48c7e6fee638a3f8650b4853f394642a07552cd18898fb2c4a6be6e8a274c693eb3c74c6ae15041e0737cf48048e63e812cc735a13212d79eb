type NotifyCallback = () => void;
type NotifyFunction = (callback: () => void) => void;
type BatchNotifyFunction = (callback: () => void) => void;
type BatchCallsCallback<T extends Array<unknown>> = (...args: T) => void;
type ScheduleFunction = (callback: () => void) => void;
/**
 * Default scheduling function used by the notify manager.
 * Schedules the callback with the system's `setTimeout(callback, 0)`.
 */
export declare const defaultScheduler: ScheduleFunction;
/**
 * Creates a notify manager, which schedules and batches notifications to subscribers. Query uses a
 * single instance of it, exported as {@link notifyManager}.
 * @returns A new notify manager.
 */
export declare function createNotifyManager(): {
  /**
   * Batches all updates scheduled inside the passed callback.
   * This is mainly used internally to optimize query client updating.
   * Batches can be nested; the queue is only flushed once the outermost `batch` call finishes.
   * The return value of `callback` is passed through.
   * @param callback - The function to run in the batch.
   * @returns The return value of `callback`.
   */
  readonly batch: <T>(callback: () => T) => T;
  /**
   * All calls to the wrapped function will be batched.
   * @param callback - The function to wrap.
   * @returns A function that schedules a call to `callback` with the given arguments.
   */
  readonly batchCalls: <T extends Array<unknown>>(callback: BatchCallsCallback<T>) => BatchCallsCallback<T>;
  /**
   * Schedules a function to be run on the next batch.
   * By default, the batch is run with a `setTimeout`, but this can be configured via `setScheduler`.
   */
  readonly schedule: (callback: NotifyCallback) => void;
  /**
   * Use this method to set a custom notify function.
   * This can be used to for example wrap notifications with `React.act` while running tests.
   * @param fn - Receives each notification callback and must call it.
   */
  readonly setNotifyFunction: (fn: NotifyFunction) => void;
  /**
   * Use this method to set a custom function to batch notifications together into a single tick.
   * Framework adapters use this to plug in their own batching primitive, so that a single query
   * update only triggers one re-render instead of one per subscriber.
   * @param fn - Receives a function that runs a batch of notifications and must call it.
   * @example
   * ```ts
   * import { notifyManager } from '@tanstack/query-core'
   * import { batch } from 'solid-js'
   *
   * notifyManager.setBatchNotifyFunction(batch)
   * ```
   */
  readonly setBatchNotifyFunction: (fn: BatchNotifyFunction) => void;
  /**
   * Configures a custom callback that schedules when the next batch runs.
   * The default behavior is `setTimeout(callback, 0)`.
   * @param fn - Receives a callback that runs the next batch, and schedules it.
   * @example
   * ```ts
   * import { notifyManager } from '@tanstack/query-core'
   *
   * // Schedule batches in the next microtask
   * notifyManager.setScheduler(queueMicrotask)
   *
   * // Schedule batches before the next frame is rendered
   * notifyManager.setScheduler(requestAnimationFrame)
   *
   * // Schedule batches some time in the future
   * notifyManager.setScheduler((cb) => setTimeout(cb, 10))
   * ```
   */
  readonly setScheduler: (fn: ScheduleFunction) => void;
};
/**
 * Handles scheduling and batching callbacks in TanStack Query.
 */
export declare const notifyManager: {
  /**
   * Batches all updates scheduled inside the passed callback.
   * This is mainly used internally to optimize query client updating.
   * Batches can be nested; the queue is only flushed once the outermost `batch` call finishes.
   * The return value of `callback` is passed through.
   * @param callback - The function to run in the batch.
   * @returns The return value of `callback`.
   */
  readonly batch: <T>(callback: () => T) => T;
  /**
   * All calls to the wrapped function will be batched.
   * @param callback - The function to wrap.
   * @returns A function that schedules a call to `callback` with the given arguments.
   */
  readonly batchCalls: <T extends Array<unknown>>(callback: BatchCallsCallback<T>) => BatchCallsCallback<T>;
  /**
   * Schedules a function to be run on the next batch.
   * By default, the batch is run with a `setTimeout`, but this can be configured via `setScheduler`.
   */
  readonly schedule: (callback: NotifyCallback) => void;
  /**
   * Use this method to set a custom notify function.
   * This can be used to for example wrap notifications with `React.act` while running tests.
   * @param fn - Receives each notification callback and must call it.
   */
  readonly setNotifyFunction: (fn: NotifyFunction) => void;
  /**
   * Use this method to set a custom function to batch notifications together into a single tick.
   * Framework adapters use this to plug in their own batching primitive, so that a single query
   * update only triggers one re-render instead of one per subscriber.
   * @param fn - Receives a function that runs a batch of notifications and must call it.
   * @example
   * ```ts
   * import { notifyManager } from '@tanstack/query-core'
   * import { batch } from 'solid-js'
   *
   * notifyManager.setBatchNotifyFunction(batch)
   * ```
   */
  readonly setBatchNotifyFunction: (fn: BatchNotifyFunction) => void;
  /**
   * Configures a custom callback that schedules when the next batch runs.
   * The default behavior is `setTimeout(callback, 0)`.
   * @param fn - Receives a callback that runs the next batch, and schedules it.
   * @example
   * ```ts
   * import { notifyManager } from '@tanstack/query-core'
   *
   * // Schedule batches in the next microtask
   * notifyManager.setScheduler(queueMicrotask)
   *
   * // Schedule batches before the next frame is rendered
   * notifyManager.setScheduler(requestAnimationFrame)
   *
   * // Schedule batches some time in the future
   * notifyManager.setScheduler((cb) => setTimeout(cb, 10))
   * ```
   */
  readonly setScheduler: (fn: ScheduleFunction) => void;
};
/**
 * Queues one snapshot notification per subscription until the notify manager flushes, so that
 * all changes before the flush lead to one snapshot read. It follows `notifyManager.setScheduler`.
 * @internal
 * @param subscribe - Registers a listener with the cache.
 * @param onStoreChange - Signals that the subscriber should read the latest snapshot.
 * @returns A cleanup function that unsubscribes and skips any queued notification.
 */
export declare function subscribeToSnapshot(subscribe: (listener: () => void) => () => void, onStoreChange: () => void): () => void;
//# sourceMappingURL=notifyManager.d.cts.map