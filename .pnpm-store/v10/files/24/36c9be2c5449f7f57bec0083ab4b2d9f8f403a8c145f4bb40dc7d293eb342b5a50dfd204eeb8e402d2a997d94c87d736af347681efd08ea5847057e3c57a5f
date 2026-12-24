import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { JsonTraceSerializer, TraceExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { createLegacyOtlpBrowserExportDelegate } from "@opentelemetry/otlp-exporter-base/browser-http";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_SPAN_EXPORTER } from "../../semconv.mjs";
// src/platform/browser/OTLPTraceExporter.ts
/**
* Collector Trace Exporter for Web
*/
var OTLPTraceExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createLegacyOtlpBrowserExportDelegate(config, JsonTraceSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_SPAN_EXPORTER, TraceExporterMetricsHelper, config.selfObsMeterProvider, "v1/traces", { "Content-Type": "application/json" }));
	}
};
export { OTLPTraceExporter };

//# sourceMappingURL=OTLPTraceExporter.mjs.map