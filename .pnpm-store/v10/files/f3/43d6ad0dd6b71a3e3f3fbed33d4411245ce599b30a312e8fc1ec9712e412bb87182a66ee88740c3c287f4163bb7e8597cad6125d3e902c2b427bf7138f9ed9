import { BaseCollector } from "./baseCollector.mjs";
import { ATTR_V8JS_HEAP_SPACE_NAME, METRIC_V8JS_MEMORY_HEAP_SPACE_AVAILABLE_SIZE, METRIC_V8JS_MEMORY_HEAP_SPACE_PHYSICAL_SIZE, METRIC_V8JS_MEMORY_HEAP_SPACE_SIZE, METRIC_V8JS_MEMORY_HEAP_USED } from "../semconv.mjs";
import * as v8 from "node:v8";
// src/metrics/heapSpacesSizeAndUsedCollector.ts
var HeapSpacesSizeAndUsedCollector = class extends BaseCollector {
	updateMetricInstruments(meter) {
		const heapSpaceSize = meter.createObservableUpDownCounter(METRIC_V8JS_MEMORY_HEAP_SPACE_SIZE, {
			description: "Total heap memory size pre-allocated for a heap space.",
			unit: "By"
		});
		const heapSpaceUsed = meter.createObservableGauge(METRIC_V8JS_MEMORY_HEAP_USED, {
			description: "Heap Memory size allocated.",
			unit: "By"
		});
		const heapSpaceAvailable = meter.createObservableGauge(METRIC_V8JS_MEMORY_HEAP_SPACE_AVAILABLE_SIZE, {
			description: "Heap space available size.",
			unit: "By"
		});
		const heapSpacePhysical = meter.createObservableGauge(METRIC_V8JS_MEMORY_HEAP_SPACE_PHYSICAL_SIZE, {
			description: "Committed size of a heap space.",
			unit: "By"
		});
		meter.addBatchObservableCallback((observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			if (data === void 0) return;
			for (const space of data) {
				const spaceName = space.space_name;
				observableResult.observe(heapSpaceSize, space.space_size, { [ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpaceUsed, space.space_used_size, { [ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpaceAvailable, space.space_available_size, { [ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
				observableResult.observe(heapSpacePhysical, space.physical_space_size, { [ATTR_V8JS_HEAP_SPACE_NAME]: spaceName });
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
		return v8.getHeapSpaceStatistics();
	}
};
export { HeapSpacesSizeAndUsedCollector };

//# sourceMappingURL=heapSpacesSizeAndUsedCollector.mjs.map