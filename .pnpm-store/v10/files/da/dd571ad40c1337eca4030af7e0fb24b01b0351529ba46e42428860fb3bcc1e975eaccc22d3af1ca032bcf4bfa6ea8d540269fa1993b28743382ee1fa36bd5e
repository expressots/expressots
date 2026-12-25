let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_common = require("./common.cjs");
const require_constants = require("./constants.cjs");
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
	return sampled === _opentelemetry_api.TraceFlags.SAMPLED || sampled === _opentelemetry_api.TraceFlags.NONE;
}
function parseHeader(header) {
	return Array.isArray(header) ? header[0] : header;
}
function getHeaderValue(carrier, getter, key) {
	return parseHeader(getter.get(carrier, key));
}
function getTraceId(carrier, getter) {
	const traceId = getHeaderValue(carrier, getter, require_constants.X_B3_TRACE_ID);
	if (typeof traceId === "string") return traceId.length === 16 ? traceId.padStart(32, "0") : traceId;
	return "";
}
function getSpanId(carrier, getter) {
	const spanId = getHeaderValue(carrier, getter, require_constants.X_B3_SPAN_ID);
	if (typeof spanId === "string") return spanId;
	return "";
}
function getDebug(carrier, getter) {
	return getHeaderValue(carrier, getter, "x-b3-flags") === "1" ? "1" : void 0;
}
function getTraceFlags(carrier, getter) {
	const traceFlags = getHeaderValue(carrier, getter, require_constants.X_B3_SAMPLED);
	if (getDebug(carrier, getter) === "1" || VALID_SAMPLED_VALUES.has(traceFlags)) return _opentelemetry_api.TraceFlags.SAMPLED;
	if (traceFlags === void 0 || VALID_UNSAMPLED_VALUES.has(traceFlags)) return _opentelemetry_api.TraceFlags.NONE;
}
/**
* Propagator for the B3 multiple-header HTTP format.
* Based on: https://github.com/openzipkin/b3-propagation
*/
var B3MultiPropagator = class {
	inject(context, carrier, setter) {
		const spanContext = _opentelemetry_api.trace.getSpanContext(context);
		if (!spanContext || !(0, _opentelemetry_api.isSpanContextValid)(spanContext) || (0, _opentelemetry_core.isTracingSuppressed)(context)) return;
		const debug = context.getValue(require_common.B3_DEBUG_FLAG_KEY);
		setter.set(carrier, require_constants.X_B3_TRACE_ID, spanContext.traceId);
		setter.set(carrier, require_constants.X_B3_SPAN_ID, spanContext.spanId);
		if (debug === "1") setter.set(carrier, require_constants.X_B3_FLAGS, debug);
		else if (spanContext.traceFlags !== void 0) setter.set(carrier, require_constants.X_B3_SAMPLED, (_opentelemetry_api.TraceFlags.SAMPLED & spanContext.traceFlags) === _opentelemetry_api.TraceFlags.SAMPLED ? "1" : "0");
	}
	extract(context, carrier, getter) {
		const traceId = getTraceId(carrier, getter);
		const spanId = getSpanId(carrier, getter);
		const traceFlags = getTraceFlags(carrier, getter);
		const debug = getDebug(carrier, getter);
		if ((0, _opentelemetry_api.isValidTraceId)(traceId) && (0, _opentelemetry_api.isValidSpanId)(spanId) && isValidSampledValue(traceFlags)) {
			context = context.setValue(require_common.B3_DEBUG_FLAG_KEY, debug);
			return _opentelemetry_api.trace.setSpanContext(context, {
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
			require_constants.X_B3_TRACE_ID,
			require_constants.X_B3_SPAN_ID,
			require_constants.X_B3_FLAGS,
			require_constants.X_B3_SAMPLED,
			require_constants.X_B3_PARENT_SPAN_ID
		];
	}
};
exports.B3MultiPropagator = B3MultiPropagator;

//# sourceMappingURL=B3MultiPropagator.cjs.map