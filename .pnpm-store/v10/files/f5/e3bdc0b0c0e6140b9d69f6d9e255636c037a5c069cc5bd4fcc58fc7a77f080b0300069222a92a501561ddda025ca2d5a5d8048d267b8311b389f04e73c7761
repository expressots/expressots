let _opentelemetry_otlp_grpc_exporter_base = require("@opentelemetry/otlp-grpc-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
const require_semconv = require("./semconv.cjs");
// src/OTLPTraceExporter.ts
/**
* OTLP Trace Exporter for Node
*/
var OTLPTraceExporter = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_grpc_exporter_base.createOtlpGrpcExportDelegate)((0, _opentelemetry_otlp_grpc_exporter_base.convertLegacyOtlpGrpcOptions)(config, "TRACES"), _opentelemetry_otlp_transformer.ProtobufTraceSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_SPAN_EXPORTER, _opentelemetry_otlp_transformer.TraceExporterMetricsHelper, config.selfObsMeterProvider, "TraceExportService", "/opentelemetry.proto.collector.trace.v1.TraceService/Export"));
	}
};
exports.OTLPTraceExporter = OTLPTraceExporter;

//# sourceMappingURL=OTLPTraceExporter.cjs.map