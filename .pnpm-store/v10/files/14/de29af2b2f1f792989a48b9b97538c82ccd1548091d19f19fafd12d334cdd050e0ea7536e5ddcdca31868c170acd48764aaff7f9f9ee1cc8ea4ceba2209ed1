const require_retrying_transport = require("../../retrying-transport.cjs");
const require_otlp_network_export_delegate = require("../../otlp-network-export-delegate.cjs");
const require_fetch_transport = require("./transport/fetch-transport.cjs");
// src/platform/browser/otlp-browser-http-export-delegate.ts
function createOtlpFetchExportDelegate(options, serializer, metrics) {
	return require_otlp_network_export_delegate.createOtlpNetworkExportDelegate(options, serializer, metrics, require_retrying_transport.createRetryingTransport({ transport: require_fetch_transport.createFetchTransport(options) }));
}
/**
* @deprecated Use {@link createOtlpFetchExportDelegate} instead. Modern browsers use `fetch` with `keepAlive: true` when `sendBeacon` is used. Use a `fetch` polyfill that mimics this behavior to keep using `sendBeacon`.
*/
function createOtlpSendBeaconExportDelegate(options, serializer, metrics) {
	return createOtlpFetchExportDelegate(options, serializer, metrics);
}
exports.createOtlpFetchExportDelegate = createOtlpFetchExportDelegate;
exports.createOtlpSendBeaconExportDelegate = createOtlpSendBeaconExportDelegate;

//# sourceMappingURL=otlp-browser-http-export-delegate.cjs.map