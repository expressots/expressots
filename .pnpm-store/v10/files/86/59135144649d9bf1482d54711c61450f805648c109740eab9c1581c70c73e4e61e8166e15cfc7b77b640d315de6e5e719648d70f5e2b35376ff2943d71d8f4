const require_otlp_http_configuration = require("../../../configuration/otlp-http-configuration.cjs");
const require_convert_legacy_http_options = require("../../../configuration/convert-legacy-http-options.cjs");
// src/platform/browser/configuration/convert-legacy-browser-http-options.ts
/**
* @deprecated this will be removed in 2.0
*
* @param config
* @param signalResourcePath
* @param requiredHeaders
*/
function convertLegacyBrowserHttpOptions(config, signalResourcePath, requiredHeaders) {
	return require_otlp_http_configuration.mergeOtlpHttpConfigurationWithDefaults({
		url: config.url,
		timeoutMillis: config.timeoutMillis,
		headers: require_convert_legacy_http_options.convertLegacyHeaders(config),
		concurrencyLimit: config.concurrencyLimit
	}, {}, require_otlp_http_configuration.getHttpConfigurationDefaults(requiredHeaders, signalResourcePath));
}
exports.convertLegacyBrowserHttpOptions = convertLegacyBrowserHttpOptions;

//# sourceMappingURL=convert-legacy-browser-http-options.cjs.map