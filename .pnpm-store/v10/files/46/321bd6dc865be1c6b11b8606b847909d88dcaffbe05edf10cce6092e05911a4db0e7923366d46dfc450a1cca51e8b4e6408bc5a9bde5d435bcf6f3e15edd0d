const require_internal = require("../internal.cjs");
const require_utils = require("../../common/utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/metrics/json/metrics.ts
const JsonMetricsSerializer = {
	serializeRequest: (arg) => {
		const request = require_internal.createExportMetricsServiceRequest([arg], require_utils.JSON_ENCODER);
		return new TextEncoder().encode(JSON.stringify(request));
	},
	deserializeResponse: (arg) => {
		if (arg.length === 0) return {};
		const decoder = new TextDecoder();
		try {
			return JSON.parse(decoder.decode(arg));
		} catch (err) {
			_opentelemetry_api.diag.warn(`Failed to parse metrics export response: ${err.message}. Returning empty response`);
			return {};
		}
	}
};
exports.JsonMetricsSerializer = JsonMetricsSerializer;

//# sourceMappingURL=metrics.cjs.map