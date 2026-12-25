"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
function getAttributesFromCollection(collection) {
	const attrs = {};
	attrs[_opentelemetry_semantic_conventions.ATTR_DB_COLLECTION_NAME] = collection.name;
	attrs[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = collection.conn.name;
	attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = collection.conn.host;
	attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = collection.conn.port;
	return attrs;
}
function setErrorStatus(span, error = {}) {
	span.recordException(error);
	span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message: `${error.message} ${error.code ? `\nMongoose Error Code: ${error.code}` : ""}`
	});
}
function applyResponseHook(span, response, responseHook, moduleVersion = void 0) {
	if (!responseHook) return;
	(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => responseHook(span, {
		moduleVersion,
		response
	}), (e) => {
		if (e) _opentelemetry_api.diag.error("mongoose instrumentation: responseHook error", e);
	}, true);
}
function handlePromiseResponse(execResponse, span, responseHook, moduleVersion = void 0) {
	if (!(execResponse instanceof Promise)) {
		applyResponseHook(span, execResponse, responseHook, moduleVersion);
		span.end();
		return execResponse;
	}
	return execResponse.then((response) => {
		applyResponseHook(span, response, responseHook, moduleVersion);
		return response;
	}).catch((err) => {
		setErrorStatus(span, err);
		throw err;
	}).finally(() => span.end());
}
function handleCallbackResponse(callback, exec, originalThis, span, args, responseHook, moduleVersion = void 0) {
	let callbackArgumentIndex = 0;
	if (args.length === 2) callbackArgumentIndex = 1;
	else if (args.length === 3) callbackArgumentIndex = 2;
	args[callbackArgumentIndex] = (err, response) => {
		if (err) setErrorStatus(span, err);
		else applyResponseHook(span, response, responseHook, moduleVersion);
		span.end();
		return callback(err, response);
	};
	return exec.apply(originalThis, args);
}
exports.getAttributesFromCollection = getAttributesFromCollection;
exports.handleCallbackResponse = handleCallbackResponse;
exports.handlePromiseResponse = handlePromiseResponse;

//# sourceMappingURL=utils.cjs.map