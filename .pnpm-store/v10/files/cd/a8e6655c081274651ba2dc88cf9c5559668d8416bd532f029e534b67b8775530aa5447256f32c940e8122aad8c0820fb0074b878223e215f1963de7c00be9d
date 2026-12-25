const require_bounded_queue_export_promise_handler = require("./bounded-queue-export-promise-handler.cjs");
const require_otlp_export_delegate = require("./otlp-export-delegate.cjs");
// src/otlp-network-export-delegate.ts
function createOtlpNetworkExportDelegate(options, serializer, metrics, transport) {
	return require_otlp_export_delegate.createOtlpExportDelegate({
		transport,
		serializer,
		promiseHandler: require_bounded_queue_export_promise_handler.createBoundedQueueExportPromiseHandler(options),
		metrics
	}, { timeout: options.timeoutMillis });
}
exports.createOtlpNetworkExportDelegate = createOtlpNetworkExportDelegate;

//# sourceMappingURL=otlp-network-export-delegate.cjs.map