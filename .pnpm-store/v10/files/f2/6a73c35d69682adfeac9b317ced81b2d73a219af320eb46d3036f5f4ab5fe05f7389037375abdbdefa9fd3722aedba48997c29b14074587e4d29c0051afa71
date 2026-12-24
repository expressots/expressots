let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base_node_http = require("@opentelemetry/otlp-exporter-base/node-http");
const require_semconv = require("../../semconv.cjs");
// src/platform/node/OTLPLogExporter.ts
/**
* Collector Logs Exporter for Node
*/
var OTLPLogExporter = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_exporter_base_node_http.createOtlpHttpExportDelegate)((0, _opentelemetry_otlp_exporter_base_node_http.convertLegacyHttpOptions)(config, "LOGS", "v1/logs", { "Content-Type": "application/json" }), _opentelemetry_otlp_transformer.JsonLogsSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_LOG_EXPORTER, _opentelemetry_otlp_transformer.LogsExporterMetricsHelper, config.selfObsMeterProvider));
	}
};
exports.OTLPLogExporter = OTLPLogExporter;

//# sourceMappingURL=OTLPLogExporter.cjs.map