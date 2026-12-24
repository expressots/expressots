const require_internal = require("../internal.cjs");
const require_utils = require("../../common/utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/logs/json/logs.ts
/**
* @experimental this serializer may receive breaking changes in minor versions, pin this package's version when using this constant
*/
const JsonLogsSerializer = {
	serializeRequest: (arg) => {
		const request = require_internal.createExportLogsServiceRequest(arg, require_utils.JSON_ENCODER);
		return new TextEncoder().encode(JSON.stringify(request));
	},
	deserializeResponse: (arg) => {
		if (arg.length === 0) return {};
		const decoder = new TextDecoder();
		try {
			return JSON.parse(decoder.decode(arg));
		} catch (err) {
			_opentelemetry_api.diag.warn(`Failed to parse logs export response: ${err.message}. Returning empty response`);
			return {};
		}
	}
};
exports.JsonLogsSerializer = JsonLogsSerializer;

//# sourceMappingURL=logs.cjs.map