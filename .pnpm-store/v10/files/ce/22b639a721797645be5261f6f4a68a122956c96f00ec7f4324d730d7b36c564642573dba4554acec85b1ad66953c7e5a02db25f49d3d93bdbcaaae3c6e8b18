import { convertLegacyOtlpGrpcOptions, createOtlpGrpcExportDelegate } from "@opentelemetry/otlp-grpc-exporter-base";
import { ProtobufTraceSerializer, TraceExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_SPAN_EXPORTER } from "./semconv.mjs";
// src/OTLPTraceExporter.ts
/**
* OTLP Trace Exporter for Node
*/
var OTLPTraceExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createOtlpGrpcExportDelegate(convertLegacyOtlpGrpcOptions(config, "TRACES"), ProtobufTraceSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_SPAN_EXPORTER, TraceExporterMetricsHelper, config.selfObsMeterProvider, "TraceExportService", "/opentelemetry.proto.collector.trace.v1.TraceService/Export"));
	}
};
export { OTLPTraceExporter };

//# sourceMappingURL=OTLPTraceExporter.mjs.map