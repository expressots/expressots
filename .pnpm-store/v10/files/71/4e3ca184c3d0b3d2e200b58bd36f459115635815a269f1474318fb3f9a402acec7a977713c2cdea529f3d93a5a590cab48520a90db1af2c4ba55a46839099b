"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_baseCollector = require("./baseCollector.cjs");
const require_semconv = require("../semconv.cjs");
let node_v8 = require("node:v8");
node_v8 = require_runtime.__toESM(node_v8);
// src/metrics/heapSpacesSizeAndUsedCollector.ts
var HeapSpacesSizeAndUsedCollector = class extends require_baseCollector.BaseCollector {
	updateMetricInstruments(meter) {
		const heapSpaceSize = meter.createObservableUpDownCounter(require_semconv.METRIC_V8JS_MEMORY_HEAP_SPACE_SIZE, {
			description: "Total heap memory size pre-allocated for a heap space.",
			unit: "By"
		});
		const heapSpaceUsed = meter.createObservableGauge(require_semconv.METRIC_V8JS_MEMORY_HEAP_USED, {
			description: "Heap Memory size allocated.",
			unit: "By"
		});
		const heapSpaceAvailable = meter.createObservableGauge(require_semconv.METRIC_V8JS_MEMORY_HEAP_SPACE_AVAILABLE_SIZE, {
			description: "Heap space available size.",
			unit: "By"
		});
		const heapSpacePhysical = meter.createObservableGauge(require_semconv.METRIC_V8JS_MEMORY_HEAP_SPACE_PHYSICAL_SIZE, {
			description: "Committed size of a heap space.",
			unit: "By"
		});
		meter.addBatchObservableCallback((observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			if (data === void 0) return;
			for (const space of data) {
				const spaceName = space.space_name;
				observableResult.observe(heapSpaceSize, space.space_size, { [require_semconv.ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpaceUsed, space.space_used_size, { [require_semconv.ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpaceAvailable, space.space_available_size, { [require_semconv.ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpacePhysical, space.physical_space_size, { [require_semconv.ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
			}
		}, [
			heapSpaceSize,
			heapSpaceUsed,
			heapSpaceAvailable,
			heapSpacePhysical
		]);
	}
	internalEnable() {}
	internalDisable() {}
	scrape() {
		return node_v8.getHeapSpaceStatistics();
	}
};
exports.HeapSpacesSizeAndUsedCollector = HeapSpacesSizeAndUsedCollector;

//# sourceMappingURL=heapSpacesSizeAndUsedCollector.cjs.map