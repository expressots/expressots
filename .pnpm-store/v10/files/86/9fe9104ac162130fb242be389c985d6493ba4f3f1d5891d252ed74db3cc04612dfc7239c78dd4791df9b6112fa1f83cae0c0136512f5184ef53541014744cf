let _opentelemetry_api = require("@opentelemetry/api");
const require_otlp_node_http_configuration = require("./otlp-node-http-configuration.cjs");
const require_otlp_node_http_env_configuration = require("./otlp-node-http-env-configuration.cjs");
const require_convert_legacy_http_options = require("../../../configuration/convert-legacy-http-options.cjs");
// src/platform/node/configuration/convert-legacy-node-http-options.ts
function convertLegacyAgentOptions(config) {
	if (typeof config.httpAgentOptions === "function") return config.httpAgentOptions;
	let legacy = config.httpAgentOptions;
	if (config.keepAlive != null) legacy = {
		keepAlive: config.keepAlive,
		...legacy
	};
	if (legacy != null) return require_otlp_node_http_configuration.httpAgentFactoryFromOptions(legacy);
	else return;
}
/**
* @deprecated this will be removed in 2.0
* @param config
* @param signalIdentifier
* @param signalResourcePath
* @param requiredHeaders
*/
function convertLegacyHttpOptions(config, signalIdentifier, signalResourcePath, requiredHeaders) {
	if (config.metadata) _opentelemetry_api.diag.warn("Metadata cannot be set when using http");
	return require_otlp_node_http_configuration.mergeOtlpNodeHttpConfigurationWithDefaults({
		url: config.url,
		headers: require_convert_legacy_http_options.convertLegacyHeaders(config),
		concurrencyLimit: config.concurrencyLimit,
		timeoutMillis: config.timeoutMillis,
		compression: config.compression,
		agentFactory: convertLegacyAgentOptions(config),
		userAgent: config.userAgent
	}, require_otlp_node_http_env_configuration.getNodeHttpConfigurationFromEnvironment(signalIdentifier, signalResourcePath), require_otlp_node_http_configuration.getNodeHttpConfigurationDefaults(requiredHeaders, signalResourcePath));
}
exports.convertLegacyHttpOptions = convertLegacyHttpOptions;

//# sourceMappingURL=convert-legacy-node-http-options.cjs.map