import { TraceFlags, isSpanContextValid, isValidSpanId, isValidTraceId, trace } from "@opentelemetry/api";
import { isTracingSuppressed } from "@opentelemetry/core";
import { B3_DEBUG_FLAG_KEY } from "./common.mjs";
import { X_B3_FLAGS, X_B3_PARENT_SPAN_ID, X_B3_SAMPLED, X_B3_SPAN_ID, X_B3_TRACE_ID } from "./constants.mjs";
// src/B3MultiPropagator.ts
const VALID_SAMPLED_VALUES = /* @__PURE__ */ new Set([
	true,
	"true",
	"True",
	"1",
	1
]);
const VALID_UNSAMPLED_VALUES = /* @__PURE__ */ new Set([
	false,
	"false",
	"False",
	"0",
	0
]);
function isValidSampledValue(sampled) {
	return sampled === TraceFlags.SAMPLED || sampled === TraceFlags.NONE;
}
function parseHeader(header) {
	return Array.isArray(header) ? header[0] : header;
}
function getHeaderValue(carrier, getter, key) {
	return parseHeader(getter.get(carrier, key));
}
function getTraceId(carrier, getter) {
	const traceId = getHeaderValue(carrier, getter, X_B3_TRACE_ID);
	if (typeof traceId === "string") return traceId.length === 16 ? traceId.padStart(32, "0") : traceId;
	return "";
}
function getSpanId(carrier, getter) {
	const spanId = getHeaderValue(carrier, getter, X_B3_SPAN_ID);
	if (typeof spanId === "string") return spanId;
	return "";
}
function getDebug(carrier, getter) {
	return getHeaderValue(carrier, getter, "x-b3-flags") === "1" ? "1" : void 0;
}
function getTraceFlags(carrier, getter) {
	const traceFlags = getHeaderValue(carrier, getter, X_B3_SAMPLED);
	if (getDebug(carrier, getter) === "1" || VALID_SAMPLED_VALUES.has(traceFlags)) return TraceFlags.SAMPLED;
	if (traceFlags === void 0 || VALID_UNSAMPLED_VALUES.has(traceFlags)) return TraceFlags.NONE;
}
/**
* Propagator for the B3 multiple-header HTTP format.
* Based on: https://github.com/openzipkin/b3-propagation
*/
var B3MultiPropagator = class {
	inject(context, carrier, setter) {
		const spanContext = trace.getSpanContext(context);
		if (!spanContext || !isSpanContextValid(spanContext) || isTracingSuppressed(context)) return;
		const debug = context.getValue(B3_DEBUG_FLAG_KEY);
		setter.set(carrier, X_B3_TRACE_ID, spanContext.traceId);
		setter.set(carrier, X_B3_SPAN_ID, spanContext.spanId);
		if (debug === "1") setter.set(carrier, X_B3_FLAGS, debug);
		else if (spanContext.traceFlags !== void 0) setter.set(carrier, X_B3_SAMPLED, (TraceFlags.SAMPLED & spanContext.traceFlags) === TraceFlags.SAMPLED ? "1" : "0");
	}
	extract(context, carrier, getter) {
		const traceId = getTraceId(carrier, getter);
		const spanId = getSpanId(carrier, getter);
		const traceFlags = getTraceFlags(carrier, getter);
		const debug = getDebug(carrier, getter);
		if (isValidTraceId(traceId) && isValidSpanId(spanId) && isValidSampledValue(traceFlags)) {
			context = context.setValue(B3_DEBUG_FLAG_KEY, debug);
			return trace.setSpanContext(context, {
				traceId,
				spanId,
				isRemote: true,
				traceFlags
			});
		}
		return context;
	}
	fields() {
		return [
			X_B3_TRACE_ID,
			X_B3_SPAN_ID,
			X_B3_FLAGS,
			X_B3_SAMPLED,
			X_B3_PARENT_SPAN_ID
		];
	}
};
export { B3MultiPropagator };

//# sourceMappingURL=B3MultiPropagator.mjs.map