let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base_node_http = require("@opentelemetry/otlp-exporter-base/node-http");
const require_semconv = require("../../semconv.cjs");
// src/platform/node/OTLPTraceExporter.ts
/**
* Collector Trace Exporter for Node with protobuf
*/
var OTLPTraceExporter = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_exporter_base_node_http.createOtlpHttpExportDelegate)((0, _opentelemetry_otlp_exporter_base_node_http.convertLegacyHttpOptions)(config, "TRACES", "v1/traces", { "Content-Type": "application/x-protobuf" }), _opentelemetry_otlp_transformer.ProtobufTraceSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_SPAN_EXPORTER, _opentelemetry_otlp_transformer.TraceExporterMetricsHelper, config.selfObsMeterProvider));
	}
};
exports.OTLPTraceExporter = OTLPTraceExporter;

//# sourceMappingURL=OTLPTraceExporter.cjs.map