let node_events = require("node:events");
let _opentelemetry_api = require("@opentelemetry/api");
const require_utils = require("./utils.cjs");
const require_AttributeNames = require("./enums/AttributeNames.cjs");
const require_semconv = require("./semconv.cjs");
// src/serverUtils.ts
/**
* Symbol to include on grpc call if it has already emitted an error event.
* grpc events that emit 'error' will also emit 'finish' and so only the
* error event should be processed.
*/
const CALL_SPAN_ENDED = Symbol("opentelemetry call span ended");
/**
* Handle patching for serverStream and Bidi type server handlers
*/
function serverStreamAndBidiHandler(span, call, original) {
	let spanEnded = false;
	const endSpan = () => {
		if (!spanEnded) {
			spanEnded = true;
			span.end();
		}
	};
	_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), call);
	call.on("finish", () => {
		if (call[CALL_SPAN_ENDED]) return;
		call[CALL_SPAN_ENDED] = true;
		span.setStatus({ code: _opentelemetry_api.SpanStatusCode.UNSET });
		span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, 0);
		endSpan();
	});
	call.on(node_events.errorMonitor, (err) => {
		if (call[CALL_SPAN_ENDED]) return;
		call[CALL_SPAN_ENDED] = true;
		span.setStatus({
			code: require_utils._grpcStatusCodeToOpenTelemetryStatusCode(err.code),
			message: err.message
		});
		const attributes = {
			[require_AttributeNames.AttributeNames.GRPC_ERROR_NAME]: err.name,
			[require_AttributeNames.AttributeNames.GRPC_ERROR_MESSAGE]: err.message
		};
		const parsedCode = require_utils.parseGrpcStatusCode(err.code);
		if (parsedCode !== void 0) attributes[require_semconv.ATTR_RPC_GRPC_STATUS_CODE] = parsedCode;
		span.setAttributes(attributes);
		endSpan();
	});
	return original.call({}, call);
}
/**
* Handle patching for clientStream and unary type server handlers
*/
function clientStreamAndUnaryHandler(span, call, callback, original) {
	const patchedCallback = (err, value) => {
		if (err) {
			if (err.code) {
				span.setStatus({
					code: require_utils._grpcStatusCodeToOpenTelemetryStatusCode(err.code),
					message: err.message
				});
				const parsedCode = require_utils.parseGrpcStatusCode(err.code);
				if (parsedCode !== void 0) span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, parsedCode);
			}
			span.setAttributes({
				[require_AttributeNames.AttributeNames.GRPC_ERROR_NAME]: err.name,
				[require_AttributeNames.AttributeNames.GRPC_ERROR_MESSAGE]: err.message
			});
		} else {
			span.setStatus({ code: _opentelemetry_api.SpanStatusCode.UNSET });
			span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, 0);
		}
		span.end();
		return callback(err, value);
	};
	_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), call);
	return original.call({}, call, patchedCallback);
}
/**
* Patch callback or EventEmitter provided by `originalFunc` and set appropriate `span`
* properties based on its result.
*/
function handleServerFunction(span, type, originalFunc, call, callback) {
	switch (type) {
		case "unary":
		case "clientStream":
		case "client_stream": return clientStreamAndUnaryHandler(span, call, callback, originalFunc);
		case "serverStream":
		case "server_stream":
		case "bidi": return serverStreamAndBidiHandler(span, call, originalFunc);
	}
}
/**
* Does not patch any callbacks or EventEmitters to omit tracing on requests
* that should not be traced.
*/
function handleUntracedServerFunction(type, originalFunc, call, callback) {
	switch (type) {
		case "unary":
		case "clientStream":
		case "client_stream": return originalFunc.call({}, call, callback);
		case "serverStream":
		case "server_stream":
		case "bidi": return originalFunc.call({}, call);
	}
}
/**
* Returns true if the server call should not be traced.
*/
function shouldNotTraceServerCall(methodName, ignoreGrpcMethods) {
	const parsedName = methodName.split("/");
	return require_utils._methodIsIgnored(parsedName[parsedName.length - 1] || methodName, ignoreGrpcMethods);
}
exports.CALL_SPAN_ENDED = CALL_SPAN_ENDED;
exports.handleServerFunction = handleServerFunction;
exports.handleUntracedServerFunction = handleUntracedServerFunction;
exports.shouldNotTraceServerCall = shouldNotTraceServerCall;

//# sourceMappingURL=serverUtils.cjs.map