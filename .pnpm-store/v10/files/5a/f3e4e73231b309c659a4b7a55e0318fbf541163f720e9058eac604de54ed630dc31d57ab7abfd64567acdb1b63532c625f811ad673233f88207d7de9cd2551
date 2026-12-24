"use strict";
const require_baseCollector = require("./baseCollector.cjs");
const require_semconv = require("../semconv.cjs");
// src/metrics/eventLoopUtilizationCollector.ts
const { eventLoopUtilization: eventLoopUtilizationCollector } = require("node:perf_hooks").performance;
var EventLoopUtilizationCollector = class extends require_baseCollector.BaseCollector {
	_lastValue = eventLoopUtilizationCollector();
	updateMetricInstruments(meter) {
		meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_UTILIZATION, {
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
exports.EventLoopUtilizationCollector = EventLoopUtilizationCollector;

//# sourceMappingURL=eventLoopUtilizationCollector.cjs.map