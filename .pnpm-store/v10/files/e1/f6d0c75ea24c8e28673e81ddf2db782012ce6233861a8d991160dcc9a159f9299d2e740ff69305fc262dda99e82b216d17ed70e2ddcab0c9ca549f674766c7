import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { ProtobufTraceSerializer, TraceExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { createLegacyOtlpBrowserExportDelegate } from "@opentelemetry/otlp-exporter-base/browser-http";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_SPAN_EXPORTER } from "../../semconv.mjs";
// src/platform/browser/OTLPTraceExporter.ts
const DEFAULT_COLLECTOR_RESOURCE_PATH = "v1/traces";
/**
* Collector Trace Exporter for Web
*/
var OTLPTraceExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createLegacyOtlpBrowserExportDelegate(config, ProtobufTraceSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_SPAN_EXPORTER, TraceExporterMetricsHelper, config.selfObsMeterProvider, DEFAULT_COLLECTOR_RESOURCE_PATH, { "Content-Type": "application/x-protobuf" }));
	}
};
export { OTLPTraceExporter };

//# sourceMappingURL=OTLPTraceExporter.mjs.map