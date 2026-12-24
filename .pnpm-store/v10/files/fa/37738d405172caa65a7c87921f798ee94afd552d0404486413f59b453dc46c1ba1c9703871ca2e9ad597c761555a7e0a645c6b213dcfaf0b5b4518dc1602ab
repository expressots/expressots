import { createExportTraceServiceRequest } from "../internal.mjs";
import { JSON_ENCODER } from "../../common/utils.mjs";
import { diag } from "@opentelemetry/api";
// src/trace/json/trace.ts
const JsonTraceSerializer = {
	serializeRequest: (arg) => {
		const request = createExportTraceServiceRequest(arg, JSON_ENCODER);
		return new TextEncoder().encode(JSON.stringify(request));
	},
	deserializeResponse: (arg) => {
		if (arg.length === 0) return {};
		const decoder = new TextDecoder();
		try {
			return JSON.parse(decoder.decode(arg));
		} catch (err) {
			diag.warn(`Failed to parse trace export response: ${err.message}. Returning empty response`);
			return {};
		}
	}
};
export { JsonTraceSerializer };

//# sourceMappingURL=trace.mjs.map