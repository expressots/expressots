const require_otlp_http_configuration = require("../../../configuration/otlp-http-configuration.cjs");
// src/platform/node/configuration/otlp-node-http-configuration.ts
function getEnvProxyAgentOptions() {
	if (!process.env.HTTP_PROXY && !process.env.http_proxy && !process.env.HTTPS_PROXY && !process.env.https_proxy) return;
	return { proxyEnv: {
		HTTP_PROXY: process.env.HTTP_PROXY,
		HTTPS_PROXY: process.env.HTTPS_PROXY,
		NO_PROXY: process.env.NO_PROXY,
		http_proxy: process.env.http_proxy,
		https_proxy: process.env.https_proxy,
		no_proxy: process.env.no_proxy
	} };
}
function httpAgentFactoryFromOptions(options) {
	/**
	* Node's native `proxyEnv` agent option is available from Node.js 22.21.0
	* and 24.5.0. Earlier supported Node.js versions keep the option in the
	* agent configuration but do not apply environment proxies to requests.
	* Applications that need proxying on those versions should provide an
	* agent factory with an explicit proxy implementation.
	*/
	return async (protocol) => {
		const isInsecure = protocol === "http:";
		const { Agent } = await (isInsecure ? import("http") : import("https"));
		const envProxyAgentOptions = getEnvProxyAgentOptions();
		if (isInsecure) {
			const { ca, cert, key, ...insecureOptions } = options;
			return new Agent({
				...envProxyAgentOptions,
				...insecureOptions
			});
		}
		return new Agent({
			...envProxyAgentOptions,
			...options
		});
	};
}
/**
* @param userProvidedConfiguration  Configuration options provided by the user in code.
* @param fallbackConfiguration Fallback to use when the {@link userProvidedConfiguration} does not specify an option.
* @param defaultConfiguration The defaults as defined by the exporter specification
*/
function mergeOtlpNodeHttpConfigurationWithDefaults(userProvidedConfiguration, fallbackConfiguration, defaultConfiguration) {
	return {
		...require_otlp_http_configuration.mergeOtlpHttpConfigurationWithDefaults(userProvidedConfiguration, fallbackConfiguration, defaultConfiguration),
		agentFactory: userProvidedConfiguration.agentFactory ?? fallbackConfiguration.agentFactory ?? defaultConfiguration.agentFactory,
		userAgent: userProvidedConfiguration.userAgent
	};
}
function getNodeHttpConfigurationDefaults(requiredHeaders, signalResourcePath) {
	return {
		...require_otlp_http_configuration.getHttpConfigurationDefaults(requiredHeaders, signalResourcePath),
		agentFactory: httpAgentFactoryFromOptions({ keepAlive: true })
	};
}
exports.getNodeHttpConfigurationDefaults = getNodeHttpConfigurationDefaults;
exports.httpAgentFactoryFromOptions = httpAgentFactoryFromOptions;
exports.mergeOtlpNodeHttpConfigurationWithDefaults = mergeOtlpNodeHttpConfigurationWithDefaults;

//# sourceMappingURL=otlp-node-http-configuration.cjs.map