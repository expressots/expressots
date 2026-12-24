const require_otlp_export_delegate = require("../../otlp-export-delegate.cjs");
const require_http_exporter_transport = require("./transport/http-exporter-transport.cjs");
const require_bounded_queue_export_promise_handler = require("../../bounded-queue-export-promise-handler.cjs");
const require_retrying_transport = require("../../retrying-transport.cjs");
const require_types = require("../../types.cjs");
const require_semconv = require("../../semconv.cjs");
const require_ExporterMetrics = require("../../ExporterMetrics.cjs");
// src/platform/node/otlp-http-export-delegate.ts
function createOtlpHttpExporterMetrics(metricsComponentType, exporterMetricsHelper, url, meterProvider) {
	return new require_ExporterMetrics.ExporterMetrics({
		componentType: metricsComponentType,
		metricsHelper: exporterMetricsHelper,
		url,
		meterProvider,
		responseAttributesFromError: (error) => {
			if (!error) return { [require_semconv.ATTR_HTTP_RESPONSE_STATUS_CODE]: 200 };
			if (!(error instanceof require_types.OTLPExporterError)) return {};
			return { [require_semconv.ATTR_HTTP_RESPONSE_STATUS_CODE]: error.code };
		}
	});
}
function createOtlpHttpExportDelegate(options, serializer, metricsComponentType, exporterMetricsHelper, meterProvider) {
	return require_otlp_export_delegate.createOtlpExportDelegate({
		transport: require_retrying_transport.createRetryingTransport({ transport: require_http_exporter_transport.createHttpExporterTransport(options) }),
		serializer,
		promiseHandler: require_bounded_queue_export_promise_handler.createBoundedQueueExportPromiseHandler(options),
		metrics: createOtlpHttpExporterMetrics(metricsComponentType, exporterMetricsHelper, options.url, meterProvider)
	}, { timeout: options.timeoutMillis });
}
exports.createOtlpHttpExportDelegate = createOtlpHttpExportDelegate;
exports.createOtlpHttpExporterMetrics = createOtlpHttpExporterMetrics;

//# sourceMappingURL=otlp-http-export-delegate.cjs.map