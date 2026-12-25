"use strict";
const require_baseCollector = require("./baseCollector.cjs");
const require_semconv = require("../semconv.cjs");
// src/metrics/eventLoopTimeCollector.ts
const { eventLoopUtilization: eventLoopUtilizationCollector } = require("node:perf_hooks").performance;
var EventLoopTimeCollector = class extends require_baseCollector.BaseCollector {
	updateMetricInstruments(meter) {
		const timeCounter = meter.createObservableCounter(require_semconv.METRIC_NODEJS_EVENTLOOP_TIME, {
			description: "Cumulative duration of time the event loop has been in each state.",
			unit: "s"
		});
		meter.addBatchObservableCallback(async (observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			if (data === void 0) return;
			observableResult.observe(timeCounter, data.active / 1e3, { [require_semconv.ATTR_NODEJS_EVENTLOOP_STATE]: require_semconv.NODEJS_EVENTLOOP_STATE_VALUE_ACTIVE });
			observableResult.observe(timeCounter, data.idle / 1e3, { [require_semconv.ATTR_NODEJS_EVENTLOOP_STATE]: require_semconv.NODEJS_EVENTLOOP_STATE_VALUE_IDLE });
		}, [timeCounter]);
	}
	internalDisable() {}
	internalEnable() {}
	scrape() {
		return eventLoopUtilizationCollector();
	}
};
exports.EventLoopTimeCollector = EventLoopTimeCollector;

//# sourceMappingURL=eventLoopTimeCollector.cjs.map