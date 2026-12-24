let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
let _opentelemetry_otlp_transformer = require("@opentelemetry/otlp-transformer");
let _opentelemetry_otlp_exporter_base_browser_http = require("@opentelemetry/otlp-exporter-base/browser-http");
const require_semconv = require("../../semconv.cjs");
// src/platform/browser/OTLPTraceExporter.ts
/**
* Collector Trace Exporter for Web
*/
var OTLPTraceExporter = class extends _opentelemetry_otlp_exporter_base.OTLPExporterBase {
	constructor(config = {}) {
		super((0, _opentelemetry_otlp_exporter_base_browser_http.createLegacyOtlpBrowserExportDelegate)(config, _opentelemetry_otlp_transformer.JsonTraceSerializer, require_semconv.OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_SPAN_EXPORTER, _opentelemetry_otlp_transformer.TraceExporterMetricsHelper, config.selfObsMeterProvider, "v1/traces", { "Content-Type": "application/json" }));
	}
};
exports.OTLPTraceExporter = OTLPTraceExporter;

//# sourceMappingURL=OTLPTraceExporter.cjs.map