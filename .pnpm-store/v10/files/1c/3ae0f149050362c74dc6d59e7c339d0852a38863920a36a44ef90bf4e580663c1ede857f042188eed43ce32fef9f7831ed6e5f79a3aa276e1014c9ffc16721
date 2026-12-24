let _opentelemetry_exporter_metrics_otlp_http = require("@opentelemetry/exporter-metrics-otlp-http");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base_browser_http = require("@opentelemetry/otlp-exporter-base/browser-http");
const require_semconv = require("../../semconv.cjs");
// src/platform/browser/OTLPMetricExporter.ts
var OTLPMetricExporter = class extends _opentelemetry_exporter_metrics_otlp_http.OTLPMetricExporterBase {
	_url;
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_exporter_base_browser_http.createLegacyOtlpBrowserExportDelegate)(config, _opentelemetry_otlp_transformer.ProtobufMetricsSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, config?.selfObsMeterProvider, "v1/metrics", { "Content-Type": "application/x-protobuf" }), config);
		this._url = config.url;
	}
	/**
	* Sets the meter provider to use to collect metrics for the exporter itself.
	* @experimental This method is experimental and is subject to breaking changes in minor releases.
	*/
	setSelfObsMeterProvider(meterProvider) {
		this.setMetrics((0, _opentelemetry_otlp_exporter_base_browser_http.createLegacyOtlpBrowserExporterMetrics)(require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, this._url, meterProvider));
	}
};
exports.OTLPMetricExporter = OTLPMetricExporter;

//# sourceMappingURL=OTLPMetricExporter.cjs.map