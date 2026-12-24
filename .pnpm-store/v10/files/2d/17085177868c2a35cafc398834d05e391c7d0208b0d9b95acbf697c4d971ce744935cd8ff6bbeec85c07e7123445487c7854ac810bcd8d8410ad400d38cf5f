import { OTLPMetricExporterBase } from "@opentelemetry/exporter-metrics-otlp-http";
import { convertLegacyOtlpGrpcOptions, createOtlpGrpcExportDelegate, createOtlpGrpcExporterMetrics } from "@opentelemetry/otlp-grpc-exporter-base";
import { MetricsExporterMetricsHelper, ProtobufMetricsSerializer } from "@opentelemetry/otlp-transformer";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_METRIC_EXPORTER } from "./semconv.mjs";
// src/OTLPMetricExporter.ts
/**
* OTLP-gRPC metric exporter
*/
var OTLPMetricExporter = class extends OTLPMetricExporterBase {
	_url;
	constructor(config) {
		super(createOtlpGrpcExportDelegate(convertLegacyOtlpGrpcOptions(config ?? {}, "METRICS"), ProtobufMetricsSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_METRIC_EXPORTER, MetricsExporterMetricsHelper, config?.selfObsMeterProvider, "MetricsExportService", "/opentelemetry.proto.collector.metrics.v1.MetricsService/Export"), config);
		this._url = config?.url;
	}
	/**
	* Sets the meter provider to use to collect metrics for the exporter itself.
	* @experimental This method is experimental and is subject to breaking changes in minor releases.
	*/
	setSelfObsMeterProvider(meterProvider) {
		this.setMetrics(createOtlpGrpcExporterMetrics(OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_METRIC_EXPORTER, MetricsExporterMetricsHelper, this._url, meterProvider));
	}
};
export { OTLPMetricExporter };

//# sourceMappingURL=OTLPMetricExporter.mjs.map