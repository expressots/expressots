let _opentelemetry_api = require("@opentelemetry/api");
const require_AttributeNames = require("./enums/AttributeNames.cjs");
const require_semconv = require("./semconv.cjs");
const require_utils = require("./utils.cjs");
let events = require("events");
// src/clientUtils.ts
/**
* Parse a package method list and return a list of methods to patch
* with both possible casings e.g. "TestMethod" & "testMethod"
*/
function getMethodsToWrap(client, methods) {
	const methodList = [];
	Object.entries(methods).forEach(([name, { originalName }]) => {
		if (!require_utils._methodIsIgnored(name, this.getConfig().ignoreGrpcMethods)) {
			methodList.push(name);
			if (originalName && client.prototype.hasOwnProperty(originalName) && name !== originalName) methodList.push(originalName);
		}
	});
	return methodList;
}
/**
* Patches a callback so that the current span for this trace is also ended
* when the callback is invoked.
*/
function patchedCallback(span, callback) {
	const wrappedFn = (err, res) => {
		if (err) {
			if (err.code) {
				span.setStatus(require_utils._grpcStatusCodeToSpanStatus(err.code));
				const parsedCode = require_utils.parseGrpcStatusCode(err.code);
				if (parsedCode !== void 0) span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, parsedCode);
			}
			span.setAttributes({
				[require_AttributeNames.AttributeNames.GRPC_ERROR_NAME]: err.name,
				[require_AttributeNames.AttributeNames.GRPC_ERROR_MESSAGE]: err.message
			});
		} else span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, 0);
		span.end();
		callback(err, res);
	};
	return _opentelemetry_api.context.bind(_opentelemetry_api.context.active(), wrappedFn);
}
function patchResponseMetadataEvent(span, call, metadataCapture) {
	call.on("metadata", (responseMetadata) => {
		metadataCapture.client.captureResponseMetadata(span, responseMetadata);
	});
}
function patchResponseStreamEvents(span, call) {
	let spanEnded = false;
	const endSpan = () => {
		if (!spanEnded) {
			span.end();
			spanEnded = true;
		}
	};
	_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), call);
	call.on(events.errorMonitor, (err) => {
		if (spanEnded) return;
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
	call.on("status", (status) => {
		if (spanEnded) return;
		span.setStatus(require_utils._grpcStatusCodeToSpanStatus(status.code));
		const parsedCode = require_utils.parseGrpcStatusCode(status.code);
		if (parsedCode !== void 0) span.setAttribute(require_semconv.ATTR_RPC_GRPC_STATUS_CODE, parsedCode);
		endSpan();
	});
}
/**
* Execute grpc client call. Apply completion span properties and end the
* span on callback or receiving an emitted event.
*/
function makeGrpcClientRemoteCall(metadataCapture, original, args, metadata, self) {
	return (span) => {
		if (!original.responseStream) {
			const callbackFuncIndex = args.findIndex((arg) => {
				return typeof arg === "function";
			});
			if (callbackFuncIndex !== -1) args[callbackFuncIndex] = patchedCallback(span, args[callbackFuncIndex]);
		}
		setSpanContext(metadata);
		const call = original.apply(self, args);
		call.on("metadata", (responseMetadata) => {
			metadataCapture.client.captureResponseMetadata(span, responseMetadata);
		});
		if (original.responseStream) patchResponseStreamEvents(span, call);
		return call;
	};
}
function getMetadataIndex(args) {
	return args.findIndex((arg) => {
		return arg && typeof arg === "object" && arg["internalRepr"] && typeof arg.getMap === "function";
	});
}
/**
* Returns the metadata argument from user provided arguments (`args`)
* If no metadata is provided in `args`: adds empty metadata to `args` and returns that empty metadata
*/
function extractMetadataOrSplice(grpcLib, args, spliceIndex) {
	let metadata;
	const metadataIndex = getMetadataIndex(args);
	if (metadataIndex === -1) {
		metadata = new grpcLib.Metadata();
		args.splice(spliceIndex, 0, metadata);
	} else metadata = args[metadataIndex];
	return metadata;
}
/**
* Returns the metadata argument from user provided arguments (`args`)
* Adds empty metadata to arguments if the default is used.
*/
function extractMetadataOrSpliceDefault(grpcClient, original, args) {
	return extractMetadataOrSplice(grpcClient, args, original.requestStream ? 0 : 1);
}
/**
* Inject opentelemetry trace context into `metadata` for use by another
* grpc receiver
* @param metadata
*/
function setSpanContext(metadata) {
	_opentelemetry_api.propagation.inject(_opentelemetry_api.context.active(), metadata, { set: (meta, k, v) => meta.set(k, v) });
}
exports.extractMetadataOrSplice = extractMetadataOrSplice;
exports.extractMetadataOrSpliceDefault = extractMetadataOrSpliceDefault;
exports.getMetadataIndex = getMetadataIndex;
exports.getMethodsToWrap = getMethodsToWrap;
exports.makeGrpcClientRemoteCall = makeGrpcClientRemoteCall;
exports.patchResponseMetadataEvent = patchResponseMetadataEvent;
exports.patchResponseStreamEvents = patchResponseStreamEvents;
exports.patchedCallback = patchedCallback;
exports.setSpanContext = setSpanContext;

//# sourceMappingURL=clientUtils.cjs.map