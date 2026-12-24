let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
require("./OTLPMetricExporterOptions.cjs");
let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
let _opentelemetry_api = require("@opentelemetry/api");
// src/OTLPMetricExporterBase.ts
const CumulativeTemporalitySelector = () => _opentelemetry_sdk_metrics.AggregationTemporality.CUMULATIVE;
const DeltaTemporalitySelector = (instrumentType) => {
	switch (instrumentType) {
		case _opentelemetry_sdk_metrics.InstrumentType.COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.GAUGE:
		case _opentelemetry_sdk_metrics.InstrumentType.HISTOGRAM:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_GAUGE: return _opentelemetry_sdk_metrics.AggregationTemporality.DELTA;
		case _opentelemetry_sdk_metrics.InstrumentType.UP_DOWN_COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_UP_DOWN_COUNTER: return _opentelemetry_sdk_metrics.AggregationTemporality.CUMULATIVE;
	}
};
const LowMemoryTemporalitySelector = (instrumentType) => {
	switch (instrumentType) {
		case _opentelemetry_sdk_metrics.InstrumentType.COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.HISTOGRAM: return _opentelemetry_sdk_metrics.AggregationTemporality.DELTA;
		case _opentelemetry_sdk_metrics.InstrumentType.GAUGE:
		case _opentelemetry_sdk_metrics.InstrumentType.UP_DOWN_COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_UP_DOWN_COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_COUNTER:
		case _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_GAUGE: return _opentelemetry_sdk_metrics.AggregationTemporality.CUMULATIVE;
	}
};
function chooseTemporalitySelectorFromEnvironment() {
	const configuredTemporality = ((0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE") ?? "cumulative").toLowerCase();
	if (configuredTemporality === "cumulative") return CumulativeTemporalitySelector;
	if (configuredTemporality === "delta") return DeltaTemporalitySelector;
	if (configuredTemporality === "lowmemory") return LowMemoryTemporalitySelector;
	_opentelemetry_api.diag.warn(`OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE is set to '${configuredTemporality}', but only 'cumulative' and 'delta' are allowed. Using default ('cumulative') instead.`);
	return CumulativeTemporalitySelector;
}
function chooseTemporalitySelector(temporalityPreference) {
	if (temporalityPreference != null) {
		if (temporalityPreference === 0) return DeltaTemporalitySelector;
		else if (temporalityPreference === 2) return LowMemoryTemporalitySelector;
		return CumulativeTemporalitySelector;
	}
	return chooseTemporalitySelectorFromEnvironment();
}
const DEFAULT_AGGREGATION = Object.freeze({ type: _opentelemetry_sdk_metrics.AggregationType.DEFAULT });
function chooseAggregationSelector(config) {
	return config?.aggregationPreference ?? (() => DEFAULT_AGGREGATION);
}
var OTLPMetricExporterBase = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	_aggregationTemporalitySelector;
	_aggregationSelector;
	constructor(delegate, config) {
		super(delegate);
		this._aggregationSelector = chooseAggregationSelector(config);
		this._aggregationTemporalitySelector = chooseTemporalitySelector(config?.temporalityPreference);
	}
	selectAggregation(instrumentType) {
		return this._aggregationSelector(instrumentType);
	}
	selectAggregationTemporality(instrumentType) {
		return this._aggregationTemporalitySelector(instrumentType);
	}
};
exports.CumulativeTemporalitySelector = CumulativeTemporalitySelector;
exports.DeltaTemporalitySelector = DeltaTemporalitySelector;
exports.LowMemoryTemporalitySelector = LowMemoryTemporalitySelector;
exports.OTLPMetricExporterBase = OTLPMetricExporterBase;

//# sourceMappingURL=OTLPMetricExporterBase.cjs.map