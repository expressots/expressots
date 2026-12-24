const require_OTLPMetricExporterBase = require("../../OTLPMetricExporterBase.cjs");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base_node_http = require("@opentelemetry/otlp-exporter-base/node-http");
const require_semconv = require("../../semconv.cjs");
// src/platform/node/OTLPMetricExporter.ts
/**
* OTLP Metric Exporter for Node.js
*/
var OTLPMetricExporter = class extends require_OTLPMetricExporterBase.OTLPMetricExporterBase {
	_url;
	constructor(config) {
		super((0, _opentelemetry_otlp_exporter_base_node_http.createOtlpHttpExportDelegate)((0, _opentelemetry_otlp_exporter_base_node_http.convertLegacyHttpOptions)(config ?? {}, "METRICS", "v1/metrics", { "Content-Type": "application/json" }), _opentelemetry_otlp_transformer.JsonMetricsSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, config?.selfObsMeterProvider), config);
		this._url = config?.url;
	}
	/**
	* Sets the meter provider to use to collect metrics for the exporter itself.
	* @experimental This method is experimental and is subject to breaking changes in minor releases.
	*/
	setSelfObsMeterProvider(meterProvider) {
		this.setMetrics((0, _opentelemetry_otlp_exporter_base_node_http.createOtlpHttpExporterMetrics)(require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, this._url, meterProvider));
	}
};
exports.OTLPMetricExporter = OTLPMetricExporter;

//# sourceMappingURL=OTLPMetricExporter.cjs.map