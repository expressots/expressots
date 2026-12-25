let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_Span = require("./Span.cjs");
const require_TracerMetrics = require("./TracerMetrics.cjs");
const require_version = require("./version.cjs");
const require_inspect = require("./inspect.cjs");
// src/Tracer.ts
const NO_ATTR_LIMITS = {
	attributeCountLimit: 1e400,
	attributeValueLengthLimit: 1e400
};
/**
* This class represents a basic tracer.
*/
var Tracer = class {
	_enabled;
	_sampler;
	_spanLimits;
	_idGenerator;
	instrumentationScope;
	_resource;
	_spanProcessor;
	_tracerMetrics;
	/**
	* Constructs a new Tracer instance.
	*/
	constructor(instrumentationScope, options) {
		this.instrumentationScope = instrumentationScope;
		this._enabled = options.tracerConfigurator?.(instrumentationScope)?.enabled ?? true;
		this._sampler = options.sampler;
		this._spanLimits = options.spanLimits;
		this._resource = options.resource;
		this._idGenerator = options.idGenerator;
		this._spanProcessor = options.spanProcessor;
		const meter = options.meterProvider.getMeter("@opentelemetry/sdk-trace", require_version.VERSION);
		this._tracerMetrics = new require_TracerMetrics.TracerMetrics(meter);
	}
	/**
	* Starts a new Span or returns the default NoopSpan based on the sampling
	* decision.
	*/
	startSpan(name, options = {}, context = _opentelemetry_api.context.active()) {
		if (options.root) context = _opentelemetry_api.trace.deleteSpan(context);
		const parentSpan = _opentelemetry_api.trace.getSpan(context);
		if (!this._enabled) {
			const parentSpanContext = parentSpan?.spanContext();
			return _opentelemetry_api.trace.wrapSpanContext(parentSpanContext && _opentelemetry_api.trace.isSpanContextValid(parentSpanContext) ? parentSpanContext : _opentelemetry_api.INVALID_SPAN_CONTEXT);
		}
		if ((0, _opentelemetry_core.isTracingSuppressed)(context)) {
			_opentelemetry_api.diag.debug("Instrumentation suppressed, returning Noop Span");
			return _opentelemetry_api.trace.wrapSpanContext(_opentelemetry_api.INVALID_SPAN_CONTEXT);
		}
		const parentSpanContext = parentSpan?.spanContext();
		const spanId = this._idGenerator.generateSpanId();
		let validParentSpanContext;
		let traceId;
		let traceState;
		if (!parentSpanContext || !_opentelemetry_api.trace.isSpanContextValid(parentSpanContext)) traceId = this._idGenerator.generateTraceId();
		else {
			traceId = parentSpanContext.traceId;
			traceState = parentSpanContext.traceState;
			validParentSpanContext = parentSpanContext;
		}
		const spanKind = options.kind ?? _opentelemetry_api.SpanKind.INTERNAL;
		const links = (options.links ?? []).map((link) => {
			return {
				context: link.context,
				...(0, _opentelemetry_core.cleanAttributes)(link.attributes, {
					attributeCountLimit: this._spanLimits.attributePerLinkCountLimit,
					attributeValueLengthLimit: this._spanLimits.attributeValueLengthLimit
				})
			};
		});
		const attrsData1 = (0, _opentelemetry_core.cleanAttributes)(options.attributes, NO_ATTR_LIMITS);
		const attributes = attrsData1.attributes ?? {};
		const samplingResult = this._sampler.shouldSample(context, traceId, name, spanKind, attributes, links);
		const recordEndMetrics = this._tracerMetrics.startSpan(parentSpanContext, samplingResult.decision);
		traceState = samplingResult.traceState ?? traceState;
		const traceFlags = samplingResult.decision === _opentelemetry_api.SamplingDecision.RECORD_AND_SAMPLED ? _opentelemetry_api.TraceFlags.SAMPLED : _opentelemetry_api.TraceFlags.NONE;
		const spanContext = {
			traceId,
			spanId,
			traceFlags,
			traceState
		};
		if (samplingResult.decision === _opentelemetry_api.SamplingDecision.NOT_RECORD) {
			_opentelemetry_api.diag.debug("Recording is off, propagating context in a non-recording span");
			return _opentelemetry_api.trace.wrapSpanContext(spanContext);
		}
		const attrsData2 = (0, _opentelemetry_core.cleanAttributes)(Object.assign(attributes, samplingResult.attributes), this._spanLimits);
		return new require_Span.SpanImpl({
			resource: this._resource,
			scope: this.instrumentationScope,
			context,
			spanContext,
			name,
			kind: spanKind,
			links,
			parentSpanContext: validParentSpanContext,
			attributes: attrsData2.attributes,
			droppedAttributesCount: (attrsData1.droppedAttributesCount ?? 0) + (attrsData2.droppedAttributesCount ?? 0),
			startTime: options.startTime,
			spanProcessor: this._spanProcessor,
			spanLimits: this._spanLimits,
			recordEndMetrics
		});
	}
	startActiveSpan(name, arg2, arg3, arg4) {
		let opts;
		let ctx;
		let fn;
		if (arguments.length < 2) return;
		else if (arguments.length === 2) fn = arg2;
		else if (arguments.length === 3) {
			opts = arg2;
			fn = arg3;
		} else {
			opts = arg2;
			ctx = arg3;
			fn = arg4;
		}
		const parentContext = ctx ?? _opentelemetry_api.context.active();
		const span = this.startSpan(name, opts, parentContext);
		const contextWithSpanSet = _opentelemetry_api.trace.setSpan(parentContext, span);
		return _opentelemetry_api.context.with(contextWithSpanSet, fn, void 0, span);
	}
	[require_inspect.inspectCustom](depth, options, inspect) {
		const payload = {
			instrumentationScope: this.instrumentationScope,
			resource: { attributes: require_inspect.settledResourceAttributes(this._resource) },
			spanLimits: this._spanLimits
		};
		return require_inspect.formatInspect("Tracer", payload, depth, options, inspect);
	}
};
exports.Tracer = Tracer;

//# sourceMappingURL=Tracer.cjs.map