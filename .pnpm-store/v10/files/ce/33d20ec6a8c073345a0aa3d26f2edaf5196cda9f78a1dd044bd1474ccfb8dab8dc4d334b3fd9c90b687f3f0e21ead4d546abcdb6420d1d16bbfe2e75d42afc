"use strict";
const require_utils = require("../utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/invocations/base.ts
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
var BaseInvocation = class {
	_span;
	_context;
	_handler;
	_contentCaptureMode;
	_startTime;
	_isEnded = false;
	_metricAttributes;
	/**
	* Start the invocation by creating and starting the underlying span.
	*
	* @param spanName Name of the span, per GenAI semantic conventions.
	* @param handler Handler providing the tracer and meter.
	* @param options Span kind, initial attributes, parent context, and start time.
	*/
	constructor(spanName, handler, options) {
		this._handler = handler;
		this._contentCaptureMode = handler.getContentCaptureMode();
		this._startTime = (0, _opentelemetry_core.timeInputToHrTime)(options.startTime ?? (0, _opentelemetry_core.hrTime)());
		this._metricAttributes = { ...options.metricAttributes };
		const parentContext = options.context ?? _opentelemetry_api.context.active();
		this._span = handler.getTracer().startSpan(spanName, {
			kind: options.kind,
			attributes: options.attributes,
			startTime: this._startTime
		}, parentContext);
		this._context = _opentelemetry_api.trace.setSpan(parentContext, this._span);
	}
	/**
	* Return whether this invocation has already ended.
	*/
	isEnded() {
		return this._isEnded;
	}
	/**
	* Return whether content (prompts, completions, system instructions, tool
	* definitions, tool calls, etc.) should be captured for this invocation.
	*
	* Uses the content capture mode snapshotted from the handler when this
	* invocation started, so in-flight invocations remain consistent even if
	* environment or configuration changes before the invocation ends.
	*/
	shouldCaptureContent() {
		return this._contentCaptureMode !== "no_content";
	}
	/**
	* Return the invocation context for explicit callback-based parentage.
	* This does not require a registered context manager or activate the context.
	*/
	getContext() {
		return this._context;
	}
	/**
	* Return the diagnostic logger configured on this invocation's handler.
	*/
	getDiag() {
		return this._handler.getDiag();
	}
	/**
	* Set a custom span attribute.
	*
	* Span attributes are per-invocation and may be high cardinality. They are NOT
	* recorded on metrics: use {@link setMetricAttribute} for that.
	*/
	setAttribute(key, value) {
		this._span.setAttribute(key, value);
		return this;
	}
	/**
	* Set multiple custom span attributes.
	*
	* Span attributes are per-invocation and may be high cardinality. They are NOT
	* recorded on metrics: use {@link setMetricAttributes} for that.
	*/
	setAttributes(attributes) {
		this._span.setAttributes(attributes);
		return this;
	}
	/**
	* Set a custom metric attribute.
	*
	* The attribute is recorded on the metrics emitted for this invocation and is NOT set
	* on the span. Every distinct value creates a new time series, so the value must be low
	* cardinality: never pass message content, user identifiers, request identifiers, or
	* other unbounded values.
	*/
	setMetricAttribute(key, value) {
		this._metricAttributes[key] = value;
		return this;
	}
	/**
	* Set multiple custom metric attributes.
	*
	* The attributes are recorded on the metrics emitted for this invocation and are NOT set
	* on the span. They must be low cardinality; see {@link setMetricAttribute}.
	*/
	setMetricAttributes(attributes) {
		Object.assign(this._metricAttributes, attributes);
		return this;
	}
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
	withContext(fn) {
		return _opentelemetry_api.context.with(this._context, () => fn(this));
	}
	/**
	* Complete the invocation successfully and end the underlying span.
	*
	* Ending an already ended invocation is a no-op. Failures while emitting the
	* invocation's telemetry are logged through the handler's diagnostic logger and are
	* never thrown at the caller; the span is ended either way.
	*/
	stop(endTime) {
		this._end(endTime);
	}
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
	fail(error, endTime) {
		this._end(endTime, error);
	}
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
	_end(endTime, error) {
		if (this._isEnded) return;
		const endHr = endTime != null ? (0, _opentelemetry_core.timeInputToHrTime)(endTime) : (0, _opentelemetry_core.hrTime)();
		this._isEnded = true;
		let errorType;
		try {
			const durationSec = (0, _opentelemetry_core.hrTimeToSeconds)((0, _opentelemetry_core.hrTimeDuration)(this._startTime, endHr));
			if (error) {
				const statusDescription = error.statusDescription;
				errorType = error.errorType ?? require_utils.getErrorType(error.exception);
				this._span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
				this._span.setStatus(statusDescription !== void 0 ? {
					code: _opentelemetry_api.SpanStatusCode.ERROR,
					message: statusDescription
				} : { code: _opentelemetry_api.SpanStatusCode.ERROR });
			}
			this._onInvocationEnd(endHr, errorType);
			this._recordMetrics(durationSec, errorType);
			this._emitContentEvent(endHr);
		} catch (err) {
			this._handler.getDiag().error("Error while ending GenAI invocation telemetry", err);
		} finally {
			this._span.end(endHr);
		}
	}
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
	_getMetricAttributes(errorType) {
		const attributes = {
			...this._getSemconvMetricAttributes(),
			...this._metricAttributes
		};
		if (errorType) attributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = errorType;
		return attributes;
	}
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
	_emitContentEvent(_endTime) {}
	/**
	* Hook for subclasses to emit invocation specific telemetry.
	*/
	_onInvocationEnd(_endTime, _errorType) {}
};
exports.BaseInvocation = BaseInvocation;

//# sourceMappingURL=base.cjs.map