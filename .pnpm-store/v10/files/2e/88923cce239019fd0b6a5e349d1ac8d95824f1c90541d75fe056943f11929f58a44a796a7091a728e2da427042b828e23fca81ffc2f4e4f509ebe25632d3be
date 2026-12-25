let _opentelemetry_otlp_grpc_exporter_base = require("@opentelemetry/otlp-grpc-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
const require_semconv = require("./semconv.cjs");
// src/OTLPLogExporter.ts
/**
* OTLP Logs Exporter for Node
*/
var OTLPLogExporter = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_grpc_exporter_base.createOtlpGrpcExportDelegate)((0, _opentelemetry_otlp_grpc_exporter_base.convertLegacyOtlpGrpcOptions)(config, "LOGS"), _opentelemetry_otlp_transformer.ProtobufLogsSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_LOG_EXPORTER, _opentelemetry_otlp_transformer.LogsExporterMetricsHelper, config.selfObsMeterProvider, "LogsExportService", "/opentelemetry.proto.collector.logs.v1.LogsService/Export"));
	}
};
exports.OTLPLogExporter = OTLPLogExporter;

//# sourceMappingURL=OTLPLogExporter.cjs.map