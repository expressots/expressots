import { createRetryingTransport } from "../../retrying-transport.mjs";
import { createOtlpNetworkExportDelegate } from "../../otlp-network-export-delegate.mjs";
import { createFetchTransport } from "./transport/fetch-transport.mjs";
// src/platform/browser/otlp-browser-http-export-delegate.ts
function createOtlpFetchExportDelegate(options, serializer, metrics) {
	return createOtlpNetworkExportDelegate(options, serializer, metrics, createRetryingTransport({ transport: createFetchTransport(options) }));
}
/**
* @deprecated Use {@link createOtlpFetchExportDelegate} instead. Modern browsers use `fetch` with `keepAlive: true` when `sendBeacon` is used. Use a `fetch` polyfill that mimics this behavior to keep using `sendBeacon`.
*/
function createOtlpSendBeaconExportDelegate(options, serializer, metrics) {
	return createOtlpFetchExportDelegate(options, serializer, metrics);
}
export { createOtlpFetchExportDelegate, createOtlpSendBeaconExportDelegate };

//# sourceMappingURL=otlp-browser-http-export-delegate.mjs.map