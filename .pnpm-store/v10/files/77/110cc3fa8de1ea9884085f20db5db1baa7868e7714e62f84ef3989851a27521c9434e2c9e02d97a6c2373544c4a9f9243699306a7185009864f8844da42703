import { createBoundedQueueExportPromiseHandler } from "./bounded-queue-export-promise-handler.mjs";
import { createOtlpExportDelegate } from "./otlp-export-delegate.mjs";
// src/otlp-network-export-delegate.ts
function createOtlpNetworkExportDelegate(options, serializer, metrics, transport) {
	return createOtlpExportDelegate({
		transport,
		serializer,
		promiseHandler: createBoundedQueueExportPromiseHandler(options),
		metrics
	}, { timeout: options.timeoutMillis });
}
export { createOtlpNetworkExportDelegate };

//# sourceMappingURL=otlp-network-export-delegate.mjs.map