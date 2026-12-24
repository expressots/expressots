import { convertLegacyOtlpGrpcOptions, createOtlpGrpcExportDelegate } from "@opentelemetry/otlp-grpc-exporter-base";
import { LogsExporterMetricsHelper, ProtobufLogsSerializer } from "@opentelemetry/otlp-transformer";
import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_LOG_EXPORTER } from "./semconv.mjs";
// src/OTLPLogExporter.ts
/**
* OTLP Logs Exporter for Node
*/
var OTLPLogExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createOtlpGrpcExportDelegate(convertLegacyOtlpGrpcOptions(config, "LOGS"), ProtobufLogsSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_GRPC_LOG_EXPORTER, LogsExporterMetricsHelper, config.selfObsMeterProvider, "LogsExportService", "/opentelemetry.proto.collector.logs.v1.LogsService/Export"));
	}
};
export { OTLPLogExporter };

//# sourceMappingURL=OTLPLogExporter.mjs.map