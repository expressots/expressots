import { BaseCollector } from "./baseCollector.mjs";
import { ATTR_V8JS_GC_TYPE, METRIC_V8JS_GC_DURATION } from "../semconv.mjs";
import { ValueType } from "@opentelemetry/api";
import * as perf_hooks from "node:perf_hooks";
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
kinds[perf_hooks.constants.NODE_PERFORMANCE_GC_MAJOR] = "major";
kinds[perf_hooks.constants.NODE_PERFORMANCE_GC_MINOR] = "minor";
kinds[perf_hooks.constants.NODE_PERFORMANCE_GC_INCREMENTAL] = "incremental";
kinds[perf_hooks.constants.NODE_PERFORMANCE_GC_WEAKCB] = "weakcb";
var GCCollector = class extends BaseCollector {
	_gcDurationByKindHistogram;
	_observer;
	constructor(config = {}) {
		super(config);
		this._observer = new perf_hooks.PerformanceObserver((list) => {
			if (!this._config.enabled) return;
			for (const entry of list.getEntries()) {
				const kind = kinds[entry.detail ? entry.detail.kind : entry.kind];
				this._gcDurationByKindHistogram?.record(entry.duration / 1e3, { [ATTR_V8JS_GC_TYPE]: kind });
			}
		});
	}
	updateMetricInstruments(meter) {
		this._gcDurationByKindHistogram = meter.createHistogram(METRIC_V8JS_GC_DURATION, {
			description: "Garbage collection duration by kind, one of major, minor, incremental or weakcb.",
			unit: "s",
			valueType: ValueType.DOUBLE,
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
export { GCCollector };

//# sourceMappingURL=gcCollector.mjs.map