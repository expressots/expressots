"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
const require_baseCollector = require("./baseCollector.cjs");
let node_perf_hooks = require("node:perf_hooks");
node_perf_hooks = require_runtime.__toESM(node_perf_hooks);
// src/metrics/eventLoopDelayCollector.ts
var EventLoopDelayCollector = class extends require_baseCollector.BaseCollector {
	_histogram;
	constructor(config = {}) {
		super(config);
		this._histogram = node_perf_hooks.monitorEventLoopDelay({ resolution: config.monitoringPrecision });
	}
	updateMetricInstruments(meter) {
		const delayMin = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_MIN, {
			description: "Event loop minimum delay.",
			unit: "s"
		});
		const delayMax = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_MAX, {
			description: "Event loop maximum delay.",
			unit: "s"
		});
		const delayMean = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_MEAN, {
			description: "Event loop mean delay.",
			unit: "s"
		});
		const delayStddev = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_STDDEV, {
			description: "Event loop standard deviation delay.",
			unit: "s"
		});
		const delayp50 = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_P50, {
			description: "Event loop 50 percentile delay.",
			unit: "s"
		});
		const delayp90 = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_P90, {
			description: "Event loop 90 percentile delay.",
			unit: "s"
		});
		const delayp99 = meter.createObservableGauge(require_semconv.METRIC_NODEJS_EVENTLOOP_DELAY_P99, {
			description: "Event loop 99 percentile delay.",
			unit: "s"
		});
		meter.addBatchObservableCallback(async (observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			if (data === void 0) return;
			if (this._histogram.count < 5) return;
			observableResult.observe(delayMin, data.min);
			observableResult.observe(delayMax, data.max);
			observableResult.observe(delayMean, data.mean);
			observableResult.observe(delayStddev, data.stddev);
			observableResult.observe(delayp50, data.p50);
			observableResult.observe(delayp90, data.p90);
			observableResult.observe(delayp99, data.p99);
			this._histogram.reset();
		}, [
			delayMin,
			delayMax,
			delayMean,
			delayStddev,
			delayp50,
			delayp90,
			delayp99
		]);
	}
	internalEnable() {
		this._histogram.enable();
	}
	internalDisable() {
		this._histogram.disable();
	}
	scrape() {
		return {
			min: this.checkNan(this._histogram.min / 1e9),
			max: this.checkNan(this._histogram.max / 1e9),
			mean: this.checkNan(this._histogram.mean / 1e9),
			stddev: this.checkNan(this._histogram.stddev / 1e9),
			p50: this.checkNan(this._histogram.percentile(50) / 1e9),
			p90: this.checkNan(this._histogram.percentile(90) / 1e9),
			p99: this.checkNan(this._histogram.percentile(99) / 1e9)
		};
	}
	checkNan(value) {
		return isNaN(value) ? 0 : value;
	}
};
exports.EventLoopDelayCollector = EventLoopDelayCollector;

//# sourceMappingURL=eventLoopDelayCollector.cjs.map