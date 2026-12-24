"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_baseCollector = require("./baseCollector.cjs");
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let node_perf_hooks = require("node:perf_hooks");
node_perf_hooks = require_runtime.__toESM(node_perf_hooks);
// src/metrics/gcCollector.ts
const DEFAULT_GC_DURATION_BUCKETS = [
	.005,
	.01,
	.025,
	.05,
	.075,
	.1,
	.25,
	.5,
	.75,
	1,
	2.5,
	5,
	7.5,
	10
];
const kinds = [];
kinds[node_perf_hooks.constants.NODE_PERFORMANCE_GC_MAJOR] = "major";
kinds[node_perf_hooks.constants.NODE_PERFORMANCE_GC_MINOR] = "minor";
kinds[node_perf_hooks.constants.NODE_PERFORMANCE_GC_INCREMENTAL] = "incremental";
kinds[node_perf_hooks.constants.NODE_PERFORMANCE_GC_WEAKCB] = "weakcb";
var GCCollector = class extends require_baseCollector.BaseCollector {
	_gcDurationByKindHistogram;
	_observer;
	constructor(config = {}) {
		super(config);
		this._observer = new node_perf_hooks.PerformanceObserver((list) => {
			if (!this._config.enabled) return;
			for (const entry of list.getEntries()) {
				const kind = kinds[entry.detail ? entry.detail.kind : entry.kind];
				this._gcDurationByKindHistogram?.record(entry.duration / 1e3, { [require_semconv.ATTR_V8JS_GC_TYPE]: kind });
			}
		});
	}
	updateMetricInstruments(meter) {
		this._gcDurationByKindHistogram = meter.createHistogram(require_semconv.METRIC_V8JS_GC_DURATION, {
			description: "Garbage collection duration by kind, one of major, minor, incremental or weakcb.",
			unit: "s",
			valueType: _opentelemetry_api.ValueType.DOUBLE,
			advice: { explicitBucketBoundaries: DEFAULT_GC_DURATION_BUCKETS }
		});
	}
	internalEnable() {
		this._observer.observe({ entryTypes: ["gc"] });
	}
	internalDisable() {
		this._observer.disconnect();
	}
};
exports.GCCollector = GCCollector;

//# sourceMappingURL=gcCollector.cjs.map