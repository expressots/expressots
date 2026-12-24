import { getHttpConfigurationDefaults, mergeOtlpHttpConfigurationWithDefaults } from "../../../configuration/otlp-http-configuration.mjs";
import { convertLegacyHeaders } from "../../../configuration/convert-legacy-http-options.mjs";
// src/platform/browser/configuration/convert-legacy-browser-http-options.ts
/**
* @deprecated this will be removed in 2.0
*
* @param config
* @param signalResourcePath
* @param requiredHeaders
*/
function convertLegacyBrowserHttpOptions(config, signalResourcePath, requiredHeaders) {
	return mergeOtlpHttpConfigurationWithDefaults({
		url: config.url,
		timeoutMillis: config.timeoutMillis,
		headers: convertLegacyHeaders(config),
		concurrencyLimit: config.concurrencyLimit
	}, {}, getHttpConfigurationDefaults(requiredHeaders, signalResourcePath));
}
export { convertLegacyBrowserHttpOptions };

//# sourceMappingURL=convert-legacy-browser-http-options.mjs.map