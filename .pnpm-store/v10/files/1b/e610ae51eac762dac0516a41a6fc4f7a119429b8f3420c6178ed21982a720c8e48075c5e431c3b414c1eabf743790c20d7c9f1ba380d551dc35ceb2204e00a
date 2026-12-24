import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { JsonLogsSerializer, LogsExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { convertLegacyHttpOptions, createOtlpHttpExportDelegate } from "@opentelemetry/otlp-exporter-base/node-http";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_LOG_EXPORTER } from "../../semconv.mjs";
// src/platform/node/OTLPLogExporter.ts
/**
* Collector Logs Exporter for Node
*/
var OTLPLogExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createOtlpHttpExportDelegate(convertLegacyHttpOptions(config, "LOGS", "v1/logs", { "Content-Type": "application/json" }), JsonLogsSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_LOG_EXPORTER, LogsExporterMetricsHelper, config.selfObsMeterProvider));
	}
};
export { OTLPLogExporter };

//# sourceMappingURL=OTLPLogExporter.mjs.map