let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_common = require("./common.cjs");
require("./constants.cjs");
// src/B3SinglePropagator.ts
const B3_CONTEXT_REGEX = /^((?:[0-9a-f]{16}){1,2})-([0-9a-f]{16})(?:-([01d](?![0-9a-f])))?(?:-([0-9a-f]{16}))?$/;
const PADDING = "0".repeat(16);
const SAMPLED_VALUES = /* @__PURE__ */ new Set(["d", "1"]);
const DEBUG_STATE = "d";
function convertToTraceId128(traceId) {
	return traceId.length === 32 ? traceId : `${PADDING}${traceId}`;
}
function convertToTraceFlags(samplingState) {
	if (samplingState && SAMPLED_VALUES.has(samplingState)) return _opentelemetry_api.TraceFlags.SAMPLED;
	return _opentelemetry_api.TraceFlags.NONE;
}
/**
* Propagator for the B3 single-header HTTP format.
* Based on: https://github.com/openzipkin/b3-propagation
*/
var B3SinglePropagator = class {
	inject(context, carrier, setter) {
		const spanContext = _opentelemetry_api.trace.getSpanContext(context);
		if (!spanContext || !(0, _opentelemetry_api.isSpanContextValid)(spanContext) || (0, _opentelemetry_core.isTracingSuppressed)(context)) return;
		const samplingState = context.getValue(require_common.B3_DEBUG_FLAG_KEY) || spanContext.traceFlags & 1;
		const value = `${spanContext.traceId}-${spanContext.spanId}-${samplingState}`;
		setter.set(carrier, "b3", value);
	}
	extract(context, carrier, getter) {
		const header = getter.get(carrier, "b3");
		const b3Context = Array.isArray(header) ? header[0] : header;
		if (typeof b3Context !== "string") return context;
		const match = b3Context.match(B3_CONTEXT_REGEX);
		if (!match) return context;
		const [, extractedTraceId, spanId, samplingState] = match;
		const traceId = convertToTraceId128(extractedTraceId);
		if (!(0, _opentelemetry_api.isValidTraceId)(traceId) || !(0, _opentelemetry_api.isValidSpanId)(spanId)) return context;
		const traceFlags = convertToTraceFlags(samplingState);
		if (samplingState === DEBUG_STATE) context = context.setValue(require_common.B3_DEBUG_FLAG_KEY, samplingState);
		return _opentelemetry_api.trace.setSpanContext(context, {
			traceId,
			spanId,
			isRemote: true,
			traceFlags
		});
	}
	fields() {
		return ["b3"];
	}
};
exports.B3SinglePropagator = B3SinglePropagator;

//# sourceMappingURL=B3SinglePropagator.cjs.map