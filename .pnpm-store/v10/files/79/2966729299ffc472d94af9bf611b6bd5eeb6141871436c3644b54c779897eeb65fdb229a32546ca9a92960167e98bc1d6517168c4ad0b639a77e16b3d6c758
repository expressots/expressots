import { BaseCollector } from "./baseCollector.mjs";
import { METRIC_NODEJS_EVENTLOOP_UTILIZATION } from "../semconv.mjs";
import { performance } from "node:perf_hooks";
// src/metrics/eventLoopUtilizationCollector.ts
const { eventLoopUtilization: eventLoopUtilizationCollector } = performance;
var EventLoopUtilizationCollector = class extends BaseCollector {
	_lastValue = eventLoopUtilizationCollector();
	updateMetricInstruments(meter) {
		meter.createObservableGauge(METRIC_NODEJS_EVENTLOOP_UTILIZATION, {
			description: "Event loop utilization",
			unit: "1"
		}).addCallback(async (observableResult) => {
			if (!this._config.enabled) return;
			const currentELU = eventLoopUtilizationCollector();
			const deltaELU = eventLoopUtilizationCollector(currentELU, this._lastValue);
			this._lastValue = currentELU;
			observableResult.observe(deltaELU.utilization);
		});
	}
	internalDisable() {}
	internalEnable() {}
};
export { EventLoopUtilizationCollector };

//# sourceMappingURL=eventLoopUtilizationCollector.mjs.map