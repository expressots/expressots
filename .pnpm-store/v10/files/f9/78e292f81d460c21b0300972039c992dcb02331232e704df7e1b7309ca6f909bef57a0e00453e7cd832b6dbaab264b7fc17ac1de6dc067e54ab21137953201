import { errorMonitor } from "node:events";
import { SpanStatusCode, context } from "@opentelemetry/api";
import { _grpcStatusCodeToOpenTelemetryStatusCode, _methodIsIgnored, parseGrpcStatusCode } from "./utils.mjs";
import { AttributeNames } from "./enums/AttributeNames.mjs";
import { ATTR_RPC_GRPC_STATUS_CODE } from "./semconv.mjs";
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
	context.bind(context.active(), call);
	call.on("finish", () => {
		if (call[CALL_SPAN_ENDED]) return;
		call[CALL_SPAN_ENDED] = true;
		span.setStatus({ code: SpanStatusCode.UNSET });
		span.setAttribute(ATTR_RPC_GRPC_STATUS_CODE, 0);
		endSpan();
	});
	call.on(errorMonitor, (err) => {
		if (call[CALL_SPAN_ENDED]) return;
		call[CALL_SPAN_ENDED] = true;
		span.setStatus({
			code: _grpcStatusCodeToOpenTelemetryStatusCode(err.code),
			message: err.message
		});
		const attributes = {
			[AttributeNames.GRPC_ERROR_NAME]: err.name,
			[AttributeNames.GRPC_ERROR_MESSAGE]: err.message
		};
		const parsedCode = parseGrpcStatusCode(err.code);
		if (parsedCode !== void 0) attributes[ATTR_RPC_GRPC_STATUS_CODE] = parsedCode;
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
					code: _grpcStatusCodeToOpenTelemetryStatusCode(err.code),
					message: err.message
				});
				const parsedCode = parseGrpcStatusCode(err.code);
				if (parsedCode !== void 0) span.setAttribute(ATTR_RPC_GRPC_STATUS_CODE, parsedCode);
			}
			span.setAttributes({
				[AttributeNames.GRPC_ERROR_NAME]: err.name,
				[AttributeNames.GRPC_ERROR_MESSAGE]: err.message
			});
		} else {
			span.setStatus({ code: SpanStatusCode.UNSET });
			span.setAttribute(ATTR_RPC_GRPC_STATUS_CODE, 0);
		}
		span.end();
		return callback(err, value);
	};
	context.bind(context.active(), call);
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
	return _methodIsIgnored(parsedName[parsedName.length - 1] || methodName, ignoreGrpcMethods);
}
export { CALL_SPAN_ENDED, handleServerFunction, handleUntracedServerFunction, shouldNotTraceServerCall };

//# sourceMappingURL=serverUtils.mjs.map