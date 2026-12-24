import { BaseCollector } from "./baseCollector.mjs";
import { ATTR_NODEJS_EVENTLOOP_STATE, METRIC_NODEJS_EVENTLOOP_TIME, NODEJS_EVENTLOOP_STATE_VALUE_ACTIVE, NODEJS_EVENTLOOP_STATE_VALUE_IDLE } from "../semconv.mjs";
import { performance } from "node:perf_hooks";
// src/metrics/eventLoopTimeCollector.ts
const { eventLoopUtilization: eventLoopUtilizationCollector } = performance;
var EventLoopTimeCollector = class extends BaseCollector {
	updateMetricInstruments(meter) {
		const timeCounter = meter.createObservableCounter(METRIC_NODEJS_EVENTLOOP_TIME, {
			description: "Cumulative duration of time the event loop has been in each state.",
			unit: "s"
		});
		meter.addBatchObservableCallback(async (observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			if (data === void 0) return;
			observableResult.observe(timeCounter, data.active / 1e3, { [ATTR_NODEJS_EVENTLOOP_STATE]: NODEJS_EVENTLOOP_STATE_VALUE_ACTIVE });
			observableResult.observe(timeCounter, data.idle / 1e3, { [ATTR_NODEJS_EVENTLOOP_STATE]: NODEJS_EVENTLOOP_STATE_VALUE_IDLE });
		}, [timeCounter]);
	}
	internalDisable() {}
	internalEnable() {}
	scrape() {
		return eventLoopUtilizationCollector();
	}
};
export { EventLoopTimeCollector };

//# sourceMappingURL=eventLoopTimeCollector.mjs.map