let _opentelemetry_core = require("@opentelemetry/core");
// src/export/InMemoryMetricExporter.ts
/**
* In-memory Metrics Exporter is a Push Metric Exporter
* which accumulates metrics data in the local memory and
* allows to inspect it (useful for e.g. unit tests).
*/
var InMemoryMetricExporter = class {
	_shutdown = false;
	_aggregationTemporality;
	_metrics = [];
	constructor(aggregationTemporality) {
		this._aggregationTemporality = aggregationTemporality;
	}
	/**
	* @inheritedDoc
	*/
	export(metrics, resultCallback) {
		if (this._shutdown) {
			setTimeout(() => resultCallback({ code: _opentelemetry_core.ExportResultCode.FAILED }), 0);
			return;
		}
		this._metrics.push(metrics);
		setTimeout(() => resultCallback({ code: _opentelemetry_core.ExportResultCode.SUCCESS }), 0);
	}
	/**
	* Returns all the collected resource metrics
	* @returns ResourceMetrics[]
	*/
	getMetrics() {
		return this._metrics;
	}
	forceFlush() {
		return Promise.resolve();
	}
	reset() {
		this._metrics = [];
	}
	selectAggregationTemporality(_instrumentType) {
		return this._aggregationTemporality;
	}
	shutdown() {
		this._shutdown = true;
		return Promise.resolve();
	}
};
exports.InMemoryMetricExporter = InMemoryMetricExporter;

//# sourceMappingURL=InMemoryMetricExporter.cjs.map