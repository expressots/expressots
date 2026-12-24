import { wrapStaticHeadersInFunction } from "./shared-configuration.mjs";
// src/configuration/convert-legacy-http-options.ts
function convertLegacyHeaders(config) {
	if (typeof config.headers === "function") return config.headers;
	return wrapStaticHeadersInFunction(config.headers);
}
export { convertLegacyHeaders };

//# sourceMappingURL=convert-legacy-http-options.mjs.map