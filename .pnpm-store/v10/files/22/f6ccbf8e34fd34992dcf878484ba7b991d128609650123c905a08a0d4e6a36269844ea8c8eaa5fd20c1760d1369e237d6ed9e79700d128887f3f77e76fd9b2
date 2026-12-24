let _opentelemetry_core = require("@opentelemetry/core");
const require_AggregationSelector = require("./AggregationSelector.cjs");
// src/export/ConsoleMetricExporter.ts
/**
* This is an implementation of {@link PushMetricExporter} that prints metrics to the
* console. This class can be used for diagnostic purposes.
*
* NOTE: This {@link PushMetricExporter} is intended for diagnostics use only, output rendered to the console may change at any time.
*/
var ConsoleMetricExporter = class ConsoleMetricExporter {
	_shutdown = false;
	_temporalitySelector;
	constructor(options) {
		this._temporalitySelector = options?.temporalitySelector ?? require_AggregationSelector.DEFAULT_AGGREGATION_TEMPORALITY_SELECTOR;
	}
	export(metrics, resultCallback) {
		if (this._shutdown) {
			resultCallback({ code: _opentelemetry_core.ExportResultCode.FAILED });
			return;
		}
		return ConsoleMetricExporter._sendMetrics(metrics, resultCallback);
	}
	forceFlush() {
		return Promise.resolve();
	}
	selectAggregationTemporality(_instrumentType) {
		return this._temporalitySelector(_instrumentType);
	}
	shutdown() {
		this._shutdown = true;
		return Promise.resolve();
	}
	static _sendMetrics(metrics, done) {
		for (const scopeMetrics of metrics.scopeMetrics) for (const metric of scopeMetrics.metrics) console.dir({
			descriptor: metric.descriptor,
			dataPointType: metric.dataPointType,
			dataPoints: metric.dataPoints
		}, { depth: null });
		done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
	}
};
exports.ConsoleMetricExporter = ConsoleMetricExporter;

//# sourceMappingURL=ConsoleMetricExporter.cjs.map