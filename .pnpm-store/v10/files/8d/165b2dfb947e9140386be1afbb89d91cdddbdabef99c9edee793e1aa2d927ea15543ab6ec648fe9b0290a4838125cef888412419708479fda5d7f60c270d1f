import { TelemetryHandler } from "../handler.mjs";
import { ContentCaptureMode, InvocationError } from "../types.mjs";
import { AttributeValue, Attributes, Context, DiagLogger, HrTime, Span, SpanKind, TimeInput } from "@opentelemetry/api";
/**
 * Options shared by all GenAI invocations.
 *
 * @experimental This interface is experimental and subject to change.
 */
export interface BaseInvocationOptions {
  /**
   * Kind of the span created for this invocation.
   *
   * Chosen by the concrete invocation rather than by the caller: use
   * {@link SpanKind.CLIENT} for operations that call out to a model provider, and
   * {@link SpanKind.INTERNAL} for in-process operations (e.g. tool or workflow
   * execution).
   */
  kind: SpanKind;
  /**
   * Initial span attributes.
   *
   * These are set at span creation time so that they are visible to samplers.
   *
   * These are NOT recorded on metrics: use {@link metricAttributes} for dimensions that
   * must appear on metrics.
   */
  attributes?: Attributes;
  /**
   * Initial metric attributes.
   *
   * These are recorded on the metrics emitted for this invocation and are NOT set on the
   * span. Each distinct combination of values creates a new time series, so they must be
   * low cardinality: never put message content, user identifiers, request identifiers, or
   * other unbounded values here.
   *
   * These override the semantic convention dimensions that the concrete invocation
   * reports (see {@link BaseInvocation._getSemconvMetricAttributes()}): when both define
   * the same key, the value given here (or later via
   * {@link BaseInvocation.setMetricAttribute}) wins. The only exception is `error.type`,
   * which always reflects the resolved failure.
   */
  metricAttributes?: Attributes;
  /**
   * Context used as the parent of this invocation.
   *
   * Defaults to the currently active context, so an invocation created inside
   * {@link BaseInvocation.withContext} of another invocation is automatically nested
   * under it.
   */
  context?: Context;
  /** Start time of the invocation. Defaults to the time the invocation is created. */
  startTime?: TimeInput;
}
/**
 * Base class for GenAI telemetry invocations.
 *
 * An invocation owns a single GenAI operation: it starts the underlying span when
 * constructed, tracks duration, exposes hooks for metric emission, event emission and
 * completion callbacks, and ends the span at most once, on {@link stop} or {@link fail}.
 * Callers should set data on the invocation and never end the span directly.
 *
 * Completing the invocation is the caller's responsibility: exactly one {@link stop} or
 * {@link fail}, including on error paths. An invocation that is never completed leaves
 * its span unfinished, so it is never exported.
 *
 * {@link withContext} activates the invocation's context for the duration of a callback.
 * The invocation may outlive the callback, for example until a returned stream is drained;
 * work that happens after the callback returns is not parented to the invocation.
 *
 * @example
 * ```typescript
 * // `InferenceInvocation` is a concrete subclass of `BaseInvocation`.
 * const invocation = new InferenceInvocation(handler, options);
 * try {
 *   // Keep the whole operation inside the callback so that spans created by the client
 *   // (and continuations after `await`) are children of the invocation span.
 *   const response = await invocation.withContext(async () => {
 *     const response = await client.chat(request);
 *     invocation.setAttribute('custom.attr', 'value');
 *     return response;
 *   });
 *   invocation.stop();
 *   return response;
 * } catch (error) {
 *   if (error instanceof OpenAI.APIError) {
 *     invocation.fail({
 *       errorType: error.type,
 *       statusDescription: getLowCardinalityStatus(error),
 *     });
 *   } else {
 *     // Non-API errors (e.g., local networking bugs or code typos)
 *     invocation.fail({
 *       exception: error instanceof Error ? error : undefined,
 *     });
 *   }
 *   throw error;
 * }
 * ```
 *
 * @experimental This class is experimental and subject to change.
 */
export declare abstract class BaseInvocation {
  protected readonly _span: Span;
  protected readonly _context: Context;
  protected readonly _handler: TelemetryHandler;
  protected readonly _contentCaptureMode: ContentCaptureMode;
  protected readonly _startTime: HrTime;
  protected _isEnded: boolean;
  protected _metricAttributes: Attributes;
  /**
   * Start the invocation by creating and starting the underlying span.
   *
   * @param spanName Name of the span, per GenAI semantic conventions.
   * @param handler Handler providing the tracer and meter.
   * @param options Span kind, initial attributes, parent context, and start time.
   */
  constructor(spanName: string, handler: TelemetryHandler, options: BaseInvocationOptions);
  /**
   * Return whether this invocation has already ended.
   */
  isEnded(): boolean;
  /**
   * Return whether content (prompts, completions, system instructions, tool
   * definitions, tool calls, etc.) should be captured for this invocation.
   *
   * Uses the content capture mode snapshotted from the handler when this
   * invocation started, so in-flight invocations remain consistent even if
   * environment or configuration changes before the invocation ends.
   */
  shouldCaptureContent(): boolean;
  /**
   * Return the invocation context for explicit callback-based parentage.
   * This does not require a registered context manager or activate the context.
   */
  getContext(): Context;
  /**
   * Return the diagnostic logger configured on this invocation's handler.
   */
  getDiag(): DiagLogger;
  /**
   * Set a custom span attribute.
   *
   * Span attributes are per-invocation and may be high cardinality. They are NOT
   * recorded on metrics: use {@link setMetricAttribute} for that.
   */
  setAttribute(key: string, value: AttributeValue): this;
  /**
   * Set multiple custom span attributes.
   *
   * Span attributes are per-invocation and may be high cardinality. They are NOT
   * recorded on metrics: use {@link setMetricAttributes} for that.
   */
  setAttributes(attributes: Attributes): this;
  /**
   * Set a custom metric attribute.
   *
   * The attribute is recorded on the metrics emitted for this invocation and is NOT set
   * on the span. Every distinct value creates a new time series, so the value must be low
   * cardinality: never pass message content, user identifiers, request identifiers, or
   * other unbounded values.
   */
  setMetricAttribute(key: string, value: AttributeValue): this;
  /**
   * Set multiple custom metric attributes.
   *
   * The attributes are recorded on the metrics emitted for this invocation and are NOT set
   * on the span. They must be low cardinality; see {@link setMetricAttribute}.
   */
  setMetricAttributes(attributes: Attributes): this;
  /**
   * Run a function with this invocation's context active, so that spans created by the
   * function (or by the libraries it calls) are children of the invocation span.
   *
   * The invocation is NOT ended by this method: the caller must always finish it with
   * {@link stop} or {@link fail}, on both the success and the error path. Completing the
   * invocation inside the callback is allowed but not required; what matters is that it
   * happens exactly once.
   *
   * The context is only active for the duration of the callback, so the callback should
   * wrap the whole operation. For asynchronous work, pass an `async` callback and `await`
   * its result: the context stays active across `await` points inside the callback, while
   * code that runs after the returned promise settles is outside the invocation context.
   * A synchronous callback is equally supported, and is the right choice when the wrapped
   * call returns a value (e.g. a stream) that is consumed later.
   *
   * @param fn Function receiving this invocation.
   * @returns Whatever `fn` returns.
   */
  withContext<T>(fn: (invocation: this) => T): T;
  /**
   * Complete the invocation successfully and end the underlying span.
   *
   * Ending an already ended invocation is a no-op. Failures while emitting the
   * invocation's telemetry are logged through the handler's diagnostic logger and are
   * never thrown at the caller; the span is ended either way.
   */
  stop(endTime?: TimeInput): void;
  /**
   * Complete the invocation with an error and end the underlying span.
   *
   * Ending an already ended invocation is a no-op. Failures while emitting the
   * invocation's telemetry are logged through the handler's diagnostic logger and are
   * never thrown at the caller, so calling this from a `catch` block cannot replace the
   * application's own error; the span is ended either way.
   *
   * @param error Error details describing the failure (an `InvocationError` with
   *   predictable, non-sensitive status description and/or error type).
   * @param endTime End time of the invocation, or `undefined` to use the current time.
   */
  fail(error: InvocationError, endTime?: TimeInput): void;
  /**
   * Shared completion path for {@link stop} and {@link fail}.
   *
   * The span is always ended once this method has taken ownership of the invocation:
   * emitting telemetry must never leave an unfinished span behind, and must never
   * surface a new exception to the instrumented application, which typically calls
   * {@link fail} from its own error path.
   *
   * @param endTime End time of the invocation, or `undefined` to use the current time.
   * @param error The error to record, or `undefined` for a successful invocation.
   */
  private _end;
  /**
   * Return the semantic convention metric dimensions for this invocation.
   *
   * Called every time metrics are recorded, so dimensions that only become known after
   * the invocation starts (e.g. `gen_ai.response.model`) should be read from the
   * invocation's current state rather than cached. Do NOT include `error.type`: it is
   * added by {@link _getMetricAttributes}.
   *
   * Subclasses should override this instead of merging {@link _metricAttributes}
   * themselves, so that caller-supplied metric attributes consistently take precedence.
   */
  protected abstract _getSemconvMetricAttributes(): Attributes;
  /**
   * Build the attributes shared by the metrics recorded for this invocation.
   *
   * Precedence, from lowest to highest:
   * 1. semantic convention dimensions from {@link _getSemconvMetricAttributes};
   * 2. caller-supplied metric attributes ({@link _metricAttributes}), so an explicit
   *    caller value overrides the value the invocation would otherwise report;
   * 3. `error.type`, when `errorType` is given, so that it always reflects the resolved
   *    failure.
   *
   * A new object is returned on every call, so callers may add per-measurement
   * dimensions to it without affecting other measurements or {@link _metricAttributes}.
   *
   * @param errorType The resolved `error.type` value, or `undefined` to omit it (on
   *   success, or for metrics that do not define the `error.type` dimension).
   */
  protected _getMetricAttributes(errorType?: string): Attributes;
  /**
   * Emit the operation-specific metrics for this invocation on stop/fail.
   *
   * Every concrete invocation must implement this: each GenAI operation has at least an
   * operation duration metric defined by the semantic conventions. A subclass with
   * nothing to record must say so explicitly with an empty body.
   *
   * Record with the attributes returned by {@link _getMetricAttributes}, passing
   * `errorType` for metrics that define the `error.type` dimension. Add any
   * per-measurement dimension (e.g. `gen_ai.token.modality`) to a copy so that it does not
   * leak into the invocation's other measurements. Pass `this._context` to the
   * recording call so that exemplars are associated with the invocation span.
   *
   * @param durationSec Duration of the invocation in seconds.
   * @param errorType The resolved `error.type` value, or `undefined` if the invocation
   *   succeeded.
   */
  protected abstract _recordMetrics(durationSec: number, errorType?: string): void;
  /**
   * Hook for subclasses to emit the invocation's log-based GenAI content event.
   *
   * Per the GenAI semantic conventions an invocation emits at most one such event:
   * inference operations emit a single `gen_ai.client.inference.operation.details`
   * carrying the whole exchange in its `gen_ai.input.messages` and
   * `gen_ai.output.messages` fields, so neither a multi-turn history nor a
   * multi-candidate response produces additional events. Operations with no content
   * event defined (embeddings, tool and agent operations) emit nothing.
   *
   * NOTE: Currently a no-op placeholder. Will be implemented with the OpenTelemetry Logs & Events API
   * once `@opentelemetry/api` and EventLogger reach stability in OpenTelemetry JavaScript.
   */
  protected _emitContentEvent(_endTime?: HrTime): void;
  /**
   * Hook for subclasses to emit invocation specific telemetry.
   */
  protected _onInvocationEnd(_endTime: HrTime, _errorType?: string): void;
}
//# sourceMappingURL=base.d.mts.map