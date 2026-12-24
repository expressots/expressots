let _opentelemetry_exporter_metrics_otlp_http = require("@opentelemetry/exporter-metrics-otlp-http");
let _opentelemetry_otlp_grpc_exporter_base = require("@opentelemetry/otlp-grpc-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
const require_semconv = require("./semconv.cjs");
// src/OTLPMetricExporter.ts
/**
* OTLP-gRPC metric exporter
*/
var OTLPMetricExporter = class extends _opentelemetry_exporter_metrics_otlp_http.OTLPMetricExporterBase {
	_url;
	constructor(config) {
		super((0, _opentelemetry_otlp_grpc_exporter_base.createOtlpGrpcExportDelegate)((0, _opentelemetry_otlp_grpc_exporter_base.convertLegacyOtlpGrpcOptions)(config ?? {}, "METRICS"), _opentelemetry_otlp_transformer.ProtobufMetricsSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, config?.selfObsMeterProvider, "MetricsExportService", "/opentelemetry.proto.collector.metrics.v1.MetricsService/Export"), config);
		this._url = config?.url;
	}
	/**
	* Sets the meter provider to use to collect metrics for the exporter itself.
	* @experimental This method is experimental and is subject to breaking changes in minor releases.
	*/
	setSelfObsMeterProvider(meterProvider) {
		this.setMetrics((0, _opentelemetry_otlp_grpc_exporter_base.createOtlpGrpcExporterMetrics)(require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_METRIC_EXPORTER, _opentelemetry_otlp_transformer.MetricsExporterMetricsHelper, this._url, meterProvider));
	}
};
exports.OTLPMetricExporter = OTLPMetricExporter;

//# sourceMappingURL=OTLPMetricExporter.cjs.map