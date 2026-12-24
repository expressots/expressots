import { diag } from "@opentelemetry/api";
import { getNodeHttpConfigurationDefaults, httpAgentFactoryFromOptions, mergeOtlpNodeHttpConfigurationWithDefaults } from "./otlp-node-http-configuration.mjs";
import { getNodeHttpConfigurationFromEnvironment } from "./otlp-node-http-env-configuration.mjs";
import { convertLegacyHeaders } from "../../../configuration/convert-legacy-http-options.mjs";
// src/platform/node/configuration/convert-legacy-node-http-options.ts
function convertLegacyAgentOptions(config) {
	if (typeof config.httpAgentOptions === "function") return config.httpAgentOptions;
	let legacy = config.httpAgentOptions;
	if (config.keepAlive != null) legacy = {
		keepAlive: config.keepAlive,
		...legacy
	};
	if (legacy != null) return httpAgentFactoryFromOptions(legacy);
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
	if (config.metadata) diag.warn("Metadata cannot be set when using http");
	return mergeOtlpNodeHttpConfigurationWithDefaults({
		url: config.url,
		headers: convertLegacyHeaders(config),
		concurrencyLimit: config.concurrencyLimit,
		timeoutMillis: config.timeoutMillis,
		compression: config.compression,
		agentFactory: convertLegacyAgentOptions(config),
		userAgent: config.userAgent
	}, getNodeHttpConfigurationFromEnvironment(signalIdentifier, signalResourcePath), getNodeHttpConfigurationDefaults(requiredHeaders, signalResourcePath));
}
export { convertLegacyHttpOptions };

//# sourceMappingURL=convert-legacy-node-http-options.mjs.map