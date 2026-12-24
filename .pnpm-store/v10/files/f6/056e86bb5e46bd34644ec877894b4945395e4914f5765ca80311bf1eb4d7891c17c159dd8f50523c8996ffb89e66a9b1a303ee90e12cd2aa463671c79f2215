let _opentelemetry_core = require("@opentelemetry/core");
let _platform = require("#platform");
// src/common/utils.ts
function hrTimeToNanos(hrTime) {
	const NANOSECONDS = BigInt(1e9);
	return BigInt(Math.trunc(hrTime[0])) * NANOSECONDS + BigInt(Math.trunc(hrTime[1]));
}
function encodeAsString(hrTime) {
	return hrTimeToNanos(hrTime).toString();
}
function identity(value) {
	return value;
}
/**
* The ProtoJSON mapping represents NaN, Infinity and -Infinity as the strings
* "NaN", "Infinity" and "-Infinity". JSON.stringify() would write them as
* null, which is not a valid double and makes receivers reject the request.
*/
function encodeDoubleAsJson(value) {
	return Number.isFinite(value) ? value : String(value);
}
/**
* Encoder for JSON format.
* Uses string timestamps, hex for span/trace IDs, base64 for Uint8Array, and
* strings for non-finite doubles.
*/
const JSON_ENCODER = {
	encodeHrTime: typeof BigInt !== "undefined" ? encodeAsString : _opentelemetry_core.hrTimeToNanoseconds,
	encodeSpanContext: identity,
	encodeOptionalSpanContext: identity,
	encodeUint8Array: _platform.encodeBase64,
	encodeDouble: encodeDoubleAsJson
};
exports.JSON_ENCODER = JSON_ENCODER;
exports.encodeAsString = encodeAsString;
exports.hrTimeToNanos = hrTimeToNanos;

//# sourceMappingURL=utils.cjs.map