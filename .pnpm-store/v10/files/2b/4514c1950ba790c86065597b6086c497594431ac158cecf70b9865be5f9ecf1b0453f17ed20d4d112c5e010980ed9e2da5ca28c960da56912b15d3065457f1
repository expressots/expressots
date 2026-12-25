import { createOtlpExportDelegate } from "../../otlp-export-delegate.mjs";
import { createHttpExporterTransport } from "./transport/http-exporter-transport.mjs";
import { createBoundedQueueExportPromiseHandler } from "../../bounded-queue-export-promise-handler.mjs";
import { createRetryingTransport } from "../../retrying-transport.mjs";
import { OTLPExporterError } from "../../types.mjs";
import { ATTR_HTTP_RESPONSE_STATUS_CODE } from "../../semconv.mjs";
import { ExporterMetrics } from "../../ExporterMetrics.mjs";
// src/platform/node/otlp-http-export-delegate.ts
function createOtlpHttpExporterMetrics(metricsComponentType, exporterMetricsHelper, url, meterProvider) {
	return new ExporterMetrics({
		componentType: metricsComponentType,
		metricsHelper: exporterMetricsHelper,
		url,
		meterProvider,
		responseAttributesFromError: (error) => {
			if (!error) return { [ATTR_HTTP_RESPONSE_STATUS_CODE]: 200 };
			if (!(error instanceof OTLPExporterError)) return {};
			return { [ATTR_HTTP_RESPONSE_STATUS_CODE]: error.code };
		}
	});
}
function createOtlpHttpExportDelegate(options, serializer, metricsComponentType, exporterMetricsHelper, meterProvider) {
	return createOtlpExportDelegate({
		transport: createRetryingTransport({ transport: createHttpExporterTransport(options) }),
		serializer,
		promiseHandler: createBoundedQueueExportPromiseHandler(options),
		metrics: createOtlpHttpExporterMetrics(metricsComponentType, exporterMetricsHelper, options.url, meterProvider)
	}, { timeout: options.timeoutMillis });
}
export { createOtlpHttpExportDelegate, createOtlpHttpExporterMetrics };

//# sourceMappingURL=otlp-http-export-delegate.mjs.map