let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_resources = require("@opentelemetry/resources");
const require_MetricReader = require("./export/MetricReader.cjs");
const require_MeterProviderSharedState = require("./state/MeterProviderSharedState.cjs");
const require_MetricCollector = require("./state/MetricCollector.cjs");
const require_settleAll = require("./settleAll.cjs");
const require_View = require("./view/View.cjs");
// src/MeterProvider.ts
/**
* This class implements the {@link MeterProvider} interface.
*/
var MeterProvider = class {
	_sharedState;
	_shutdown = false;
	constructor(options) {
		this._sharedState = new require_MeterProviderSharedState.MeterProviderSharedState(options?.resource ?? (0, _opentelemetry_resources.defaultResource)(), options?.viewMatchingMode ?? "independent");
		if (options?.views != null && options.views.length > 0) for (const viewOption of options.views) this._sharedState.viewRegistry.addView(new require_View.View(viewOption));
		if (options?.readers != null && options.readers.length > 0) for (const metricReader of options.readers) {
			const collector = new require_MetricCollector.MetricCollector(this._sharedState, metricReader);
			metricReader.setMetricProducer(collector);
			this._sharedState.metricCollectors.push(collector);
			if (options.sdkMetricsEnabled && metricReader instanceof require_MetricReader.MetricReader) metricReader._setSelfObsMeterProvider(this);
		}
	}
	/**
	* Get a meter with the configuration of the MeterProvider.
	*/
	getMeter(name, version = "", options = {}) {
		if (this._shutdown) {
			_opentelemetry_api.diag.warn("A shutdown MeterProvider cannot provide a Meter");
			return (0, _opentelemetry_api.createNoopMeter)();
		}
		if (typeof name !== "string" || name.length === 0) {
			_opentelemetry_api.diag.warn("Invalid MeterProvider instrumentation scope name, using empty string");
			name = "";
		}
		return this._sharedState.getMeterSharedState({
			name,
			version,
			schemaUrl: options.schemaUrl
		}).meter;
	}
	/**
	* Shut down the MeterProvider and all registered
	* MetricReaders.
	*
	* Returns a promise which is resolved when all flushes are complete.
	*/
	async shutdown(options) {
		if (this._shutdown) {
			_opentelemetry_api.diag.warn("shutdown may only be called once per MeterProvider");
			return;
		}
		this._shutdown = true;
		await require_settleAll.settleAll(this._sharedState.metricCollectors.map((collector) => () => collector.shutdown(options)));
	}
	/**
	* Notifies all registered MetricReaders to flush any buffered data.
	*
	* Returns a promise which is resolved when all flushes are complete.
	*/
	async forceFlush(options) {
		if (this._shutdown) {
			_opentelemetry_api.diag.warn("invalid attempt to force flush after MeterProvider shutdown");
			return;
		}
		await require_settleAll.settleAll(this._sharedState.metricCollectors.map((collector) => () => collector.forceFlush(options)));
	}
};
exports.MeterProvider = MeterProvider;

//# sourceMappingURL=MeterProvider.cjs.map