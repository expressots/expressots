const require_otlp_browser_http_export_delegate = require("../otlp-browser-http-export-delegate.cjs");
const require_convert_legacy_browser_http_options = require("./convert-legacy-browser-http-options.cjs");
const require_semconv = require("../../../semconv.cjs");
const require_ExporterMetrics = require("../../../ExporterMetrics.cjs");
// src/platform/browser/configuration/create-legacy-browser-delegate.ts
/**
* @deprecated
*/
function createLegacyOtlpBrowserExporterMetrics(metricsComponentType, exporterMetricsHelper, url, meterProvider) {
	return new require_ExporterMetrics.ExporterMetrics({
		componentType: metricsComponentType,
		metricsHelper: exporterMetricsHelper,
		url,
		meterProvider,
		responseAttributesFromError: (error) => {
			if (!error) return { [require_semconv.ATTR_HTTP_RESPONSE_STATUS_CODE]: 200 };
			if (!(error instanceof Error)) return {};
			if (error.message.startsWith("Fetch request failed with non-retryable status ")) {
				const statusStr = error.message.substring(47);
				return { [require_semconv.ATTR_HTTP_RESPONSE_STATUS_CODE]: Number(statusStr) };
			}
			return {};
		}
	});
}
/**
* @deprecated
* @param config
* @param serializer
* @param signalResourcePath
* @param requiredHeaders
*/
function createLegacyOtlpBrowserExportDelegate(config, serializer, metricsComponentType, exporterMetricsHelper, meterProvider, signalResourcePath, requiredHeaders) {
	const options = require_convert_legacy_browser_http_options.convertLegacyBrowserHttpOptions(config, signalResourcePath, requiredHeaders);
	return require_otlp_browser_http_export_delegate.createOtlpFetchExportDelegate(options, serializer, createLegacyOtlpBrowserExporterMetrics(metricsComponentType, exporterMetricsHelper, options.url, config.selfObsMeterProvider));
}
exports.createLegacyOtlpBrowserExportDelegate = createLegacyOtlpBrowserExportDelegate;
exports.createLegacyOtlpBrowserExporterMetrics = createLegacyOtlpBrowserExporterMetrics;

//# sourceMappingURL=create-legacy-browser-delegate.cjs.map