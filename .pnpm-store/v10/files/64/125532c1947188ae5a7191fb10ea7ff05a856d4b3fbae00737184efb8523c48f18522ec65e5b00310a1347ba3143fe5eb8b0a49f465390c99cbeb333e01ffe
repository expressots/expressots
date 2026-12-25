import { OTLPMetricExporterBase } from "../../OTLPMetricExporterBase.mjs";
import { JsonMetricsSerializer, MetricsExporterMetricsHelper } from "@opentelemetry/otlp-transformer";
import { createLegacyOtlpBrowserExportDelegate, createLegacyOtlpBrowserExporterMetrics } from "@opentelemetry/otlp-exporter-base/browser-http";
import { OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_METRIC_EXPORTER } from "../../semconv.mjs";
// src/platform/browser/OTLPMetricExporter.ts
/**
* Collector Metric Exporter for Web
*/
var OTLPMetricExporter = class extends OTLPMetricExporterBase {
	_url;
	constructor(config) {
		super(createLegacyOtlpBrowserExportDelegate(config ?? {}, JsonMetricsSerializer, OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_METRIC_EXPORTER, MetricsExporterMetricsHelper, config?.selfObsMeterProvider, "v1/metrics", { "Content-Type": "application/json" }), config);
		this._url = config?.url;
	}
	/**
	* Sets the meter provider to use to collect metrics for the exporter itself.
	* @experimental This method is experimental and is subject to breaking changes in minor releases.
	*/
	setSelfObsMeterProvider(meterProvider) {
		this.setMetrics(createLegacyOtlpBrowserExporterMetrics(OTEL_COMPONENT_TYPE_VALUE_OTLP_HTTP_JSON_METRIC_EXPORTER, MetricsExporterMetricsHelper, this._url, meterProvider));
	}
};
export { OTLPMetricExporter };

//# sourceMappingURL=OTLPMetricExporter.mjs.map