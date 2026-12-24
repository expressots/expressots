import { createOtlpFetchExportDelegate } from "../otlp-browser-http-export-delegate.mjs";
import { convertLegacyBrowserHttpOptions } from "./convert-legacy-browser-http-options.mjs";
import { ATTR_HTTP_RESPONSE_STATUS_CODE } from "../../../semconv.mjs";
import { ExporterMetrics } from "../../../ExporterMetrics.mjs";
// src/platform/browser/configuration/create-legacy-browser-delegate.ts
/**
* @deprecated
*/
function createLegacyOtlpBrowserExporterMetrics(metricsComponentType, exporterMetricsHelper, url, meterProvider) {
	return new ExporterMetrics({
		componentType: metricsComponentType,
		metricsHelper: exporterMetricsHelper,
		url,
		meterProvider,
		responseAttributesFromError: (error) => {
			if (!error) return { [ATTR_HTTP_RESPONSE_STATUS_CODE]: 200 };
			if (!(error instanceof Error)) return {};
			if (error.message.startsWith("Fetch request failed with non-retryable status ")) {
				const statusStr = error.message.substring(47);
				return { [ATTR_HTTP_RESPONSE_STATUS_CODE]: Number(statusStr) };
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
	const options = convertLegacyBrowserHttpOptions(config, signalResourcePath, requiredHeaders);
	return createOtlpFetchExportDelegate(options, serializer, createLegacyOtlpBrowserExporterMetrics(metricsComponentType, exporterMetricsHelper, options.url, config.selfObsMeterProvider));
}
export { createLegacyOtlpBrowserExportDelegate, createLegacyOtlpBrowserExporterMetrics };

//# sourceMappingURL=create-legacy-browser-delegate.mjs.map