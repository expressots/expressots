const require_shared_configuration = require("./shared-configuration.cjs");
// src/configuration/convert-legacy-http-options.ts
function convertLegacyHeaders(config) {
	if (typeof config.headers === "function") return config.headers;
	return require_shared_configuration.wrapStaticHeadersInFunction(config.headers);
}
exports.convertLegacyHeaders = convertLegacyHeaders;

//# sourceMappingURL=convert-legacy-http-options.cjs.map