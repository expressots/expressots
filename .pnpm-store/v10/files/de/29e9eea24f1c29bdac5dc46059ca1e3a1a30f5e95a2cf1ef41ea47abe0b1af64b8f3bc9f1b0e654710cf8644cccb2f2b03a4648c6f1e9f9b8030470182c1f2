let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_SpanProcessorMetrics = require("./SpanProcessorMetrics.cjs");
const require_semconv = require("../semconv.cjs");
// src/export/SimpleSpanProcessor.ts
/**
* An implementation of the {@link SpanProcessor} that converts the {@link Span}
* to {@link ReadableSpan} and passes it to the configured exporter.
*
* Only spans that are sampled are converted.
*
* NOTE: This {@link SpanProcessor} exports every ended span individually instead of batching spans together, which causes significant performance overhead with most exporters. For production use, please consider using the {@link BatchSpanProcessor} instead.
*/
var SimpleSpanProcessor = class {
	_exporter;
	_metrics;
	_shutdownOnce;
	_pendingExports;
	constructor(options) {
		this._exporter = options.exporter;
		this._shutdownOnce = new _opentelemetry_core.BindOnceFuture(this._shutdown, this);
		this._pendingExports = /* @__PURE__ */ new Set();
		const meter = options.selfObsMeterProvider ? options.selfObsMeterProvider.getMeter("@opentelemetry/sdk-trace") : (0, _opentelemetry_api.createNoopMeter)();
		this._metrics = new require_SpanProcessorMetrics.SpanProcessorMetrics(require_semconv.OTEL_COMPONENT_TYPE_VALUE_SIMPLE_SPAN_PROCESSOR, meter);
	}
	async forceFlush() {
		const results = await Promise.allSettled(Array.from(this._pendingExports));
		if (this._exporter.forceFlush) await this._exporter.forceFlush();
		const failure = results.find((result) => result.status === "rejected");
		if (failure !== void 0) throw failure.reason;
	}
	onStart(_span, _parentContext) {}
	onEnd(span) {
		if (this._shutdownOnce.isCalled) return;
		if ((span.spanContext().traceFlags & _opentelemetry_api.TraceFlags.SAMPLED) === 0) return;
		const pendingExport = this._doExport(span);
		this._pendingExports.add(pendingExport);
		pendingExport.then(() => {
			this._pendingExports.delete(pendingExport);
		}, (err) => {
			(0, _opentelemetry_core.globalErrorHandler)(err);
			this._pendingExports.delete(pendingExport);
		});
	}
	async _doExport(span) {
		if (span.resource.asyncAttributesPending) await span.resource.waitForAsyncAttributes?.();
		const result = await _opentelemetry_core.internal._export(this._exporter, [span]);
		this._metrics.finishSpans(1, result.error);
		if (result.code !== _opentelemetry_core.ExportResultCode.SUCCESS) throw result.error ?? /* @__PURE__ */ new Error(`SimpleSpanProcessor: span export failed (status ${result})`);
	}
	shutdown() {
		return this._shutdownOnce.call();
	}
	_shutdown() {
		this._metrics.shutdown();
		return this._exporter.shutdown();
	}
};
exports.SimpleSpanProcessor = SimpleSpanProcessor;

//# sourceMappingURL=SimpleSpanProcessor.cjs.map