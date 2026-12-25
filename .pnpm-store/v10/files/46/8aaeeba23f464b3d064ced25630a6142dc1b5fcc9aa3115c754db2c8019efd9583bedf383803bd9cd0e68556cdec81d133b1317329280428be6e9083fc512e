let _opentelemetry_api = require("@opentelemetry/api");
// src/utils.ts
const URI_REGEX = /(?:([A-Za-z0-9+.-]+):(?:\/\/)?)?(?<name>[A-Za-z0-9+.-]+):(?<port>[0-9+.-]+)$/;
/**
* Coerce a value to a port number. Returns the port when it is an integer in
* [0, 65535], or undefined otherwise.
*/
function parsePort(value) {
	if (value == null) return void 0;
	const port = Number(value);
	if (Number.isInteger(port) && port >= 0 && port <= 65535) return port;
}
/**
* Returns a gRPC status code when it is a non-negative safe integer, or
* undefined otherwise. The value typically comes from @grpc/grpc-js, which
* parses the `grpc-status` trailer with Number() without range validation.
*/
function parseGrpcStatusCode(value) {
	if (typeof value !== "number") return void 0;
	if (!Number.isSafeInteger(value) || value < 0) return void 0;
	return value;
}
/**
* Convert a grpc status code to an opentelemetry SpanStatus code.
* @param status
*/
const _grpcStatusCodeToOpenTelemetryStatusCode = (status) => {
	if (status !== void 0 && status === 0) return _opentelemetry_api.SpanStatusCode.UNSET;
	return _opentelemetry_api.SpanStatusCode.ERROR;
};
const _grpcStatusCodeToSpanStatus = (status) => {
	return { code: _grpcStatusCodeToOpenTelemetryStatusCode(status) };
};
/**
* Returns true if methodName matches pattern
* @param methodName the name of the method
* @param pattern Match pattern
*/
const _satisfiesPattern = (methodName, pattern) => {
	if (typeof pattern === "string") return pattern.toLowerCase() === methodName.toLowerCase();
	else if (pattern instanceof RegExp) return pattern.test(methodName);
	else if (typeof pattern === "function") return pattern(methodName);
	else return false;
};
/**
* Returns true if the current plugin configuration
* ignores the given method.
* @param methodName the name of the method
* @param ignoredMethods a list of matching patterns
* @param onException an error handler for matching exceptions
*/
const _methodIsIgnored = (methodName, ignoredMethods) => {
	if (!ignoredMethods) return false;
	for (const pattern of ignoredMethods) if (_satisfiesPattern(methodName, pattern)) return true;
	return false;
};
/**
* Return method and service values getting from grpc name/path
* @param name the grpc name/path
*/
const _extractMethodAndService = (name) => {
	const serviceMethod = name.replace(/^\//, "").split("/");
	return {
		service: serviceMethod.shift() || "",
		method: serviceMethod.join("/")
	};
};
function metadataCapture(type, metadataToAdd) {
	const normalizedMetadataAttributes = new Map(metadataToAdd.map((value) => [value.toLowerCase(), value.toLowerCase().replace(/-/g, "_")]));
	return (span, metadata) => {
		for (const [capturedMetadata, normalizedMetadata] of normalizedMetadataAttributes) {
			const metadataValues = metadata.get(capturedMetadata).flatMap((value) => typeof value === "string" ? value.toString() : []);
			if (metadataValues === void 0 || metadataValues.length === 0) continue;
			const key = `rpc.${type}.metadata.${normalizedMetadata}`;
			span.setAttribute(key, metadataValues);
		}
	};
}
exports.URI_REGEX = URI_REGEX;
exports._extractMethodAndService = _extractMethodAndService;
exports._grpcStatusCodeToOpenTelemetryStatusCode = _grpcStatusCodeToOpenTelemetryStatusCode;
exports._grpcStatusCodeToSpanStatus = _grpcStatusCodeToSpanStatus;
exports._methodIsIgnored = _methodIsIgnored;
exports.metadataCapture = metadataCapture;
exports.parseGrpcStatusCode = parseGrpcStatusCode;
exports.parsePort = parsePort;

//# sourceMappingURL=utils.cjs.map