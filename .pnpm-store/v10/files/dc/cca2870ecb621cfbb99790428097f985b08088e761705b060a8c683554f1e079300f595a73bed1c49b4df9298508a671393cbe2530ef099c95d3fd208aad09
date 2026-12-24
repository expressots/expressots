let _opentelemetry_api = require("@opentelemetry/api");
// src/util.ts
/**
* Parses headers from config leaving only those that have defined values
* @param partialHeaders
*/
function validateAndNormalizeHeaders(partialHeaders) {
	const headers = {};
	Object.entries(partialHeaders ?? {}).forEach(([key, value]) => {
		if (typeof value !== "undefined") headers[key] = String(value);
		else _opentelemetry_api.diag.warn(`Header "${key}" has invalid value (${value}) and will be ignored`);
	});
	return headers;
}
exports.validateAndNormalizeHeaders = validateAndNormalizeHeaders;

//# sourceMappingURL=util.cjs.map