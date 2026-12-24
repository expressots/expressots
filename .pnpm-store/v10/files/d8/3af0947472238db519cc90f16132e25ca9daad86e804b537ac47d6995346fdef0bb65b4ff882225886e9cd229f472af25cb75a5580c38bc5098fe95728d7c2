import { createExportMetricsServiceRequest } from "../internal.mjs";
import { JSON_ENCODER } from "../../common/utils.mjs";
import { diag } from "@opentelemetry/api";
// src/metrics/json/metrics.ts
const JsonMetricsSerializer = {
	serializeRequest: (arg) => {
		const request = createExportMetricsServiceRequest([arg], JSON_ENCODER);
		return new TextEncoder().encode(JSON.stringify(request));
	},
	deserializeResponse: (arg) => {
		if (arg.length === 0) return {};
		const decoder = new TextDecoder();
		try {
			return JSON.parse(decoder.decode(arg));
		} catch (err) {
			diag.warn(`Failed to parse metrics export response: ${err.message}. Returning empty response`);
			return {};
		}
	}
};
export { JsonMetricsSerializer };

//# sourceMappingURL=metrics.mjs.map