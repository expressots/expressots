import { OTLPExporterBase } from "@opentelemetry/otlp-exporter-base";
import { JsonLogsSerializer, LogsExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { createLegacyOtlpBrowserExportDelegate } from "@opentelemetry/otlp-exporter-base/browser-http";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_LOG_EXPORTER } from "../../semconv.mjs";
// src/platform/browser/OTLPLogExporter.ts
/**
* Collector Logs Exporter for Web
*/
var OTLPLogExporter = class extends OTLPExporterBase {
	constructor(config = {}) {
		super(createLegacyOtlpBrowserExportDelegate(config, JsonLogsSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_LOG_EXPORTER, LogsExporterMetricsHelper, config.selfObsMeterProvider, "v1/logs", { "Content-Type": "application/json" }));
	}
};
export { OTLPLogExporter };

//# sourceMappingURL=OTLPLogExporter.mjs.map