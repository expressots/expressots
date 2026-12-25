"use strict";
const require_semconv = require("./semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/utils.ts
const removeSuffixFromStringIfExists = (str, suffixToRemove) => {
	const suffixLength = suffixToRemove.length;
	return str?.slice(-suffixLength) === suffixToRemove ? str.slice(0, str.length - suffixLength) : str;
};
const normalizeV3Request = (serviceName, commandNameWithSuffix, commandInput, region) => {
	return {
		serviceName: serviceName?.replace(/\s+/g, ""),
		commandName: removeSuffixFromStringIfExists(commandNameWithSuffix, "Command"),
		commandInput,
		region
	};
};
const extractAttributesFromNormalizedRequest = (normalizedRequest) => {
	return {
		[require_semconv.ATTR_RPC_SYSTEM]: "aws-api",
		[require_semconv.ATTR_RPC_METHOD]: normalizedRequest.commandName,
		[require_semconv.ATTR_RPC_SERVICE]: normalizedRequest.serviceName,
		["cloud.region"]: normalizedRequest.region
	};
};
const bindPromise = (target, contextForCallbacks, rebindCount = 1) => {
	const origThen = target.then;
	target.then = function(onFulfilled, onRejected) {
		const newOnFulfilled = _opentelemetry_api.context.bind(contextForCallbacks, onFulfilled);
		const newOnRejected = _opentelemetry_api.context.bind(contextForCallbacks, onRejected);
		const patchedPromise = origThen.call(this, newOnFulfilled, newOnRejected);
		return rebindCount > 1 ? bindPromise(patchedPromise, contextForCallbacks, rebindCount - 1) : patchedPromise;
	};
	return target;
};
exports.bindPromise = bindPromise;
exports.extractAttributesFromNormalizedRequest = extractAttributesFromNormalizedRequest;
exports.normalizeV3Request = normalizeV3Request;
exports.removeSuffixFromStringIfExists = removeSuffixFromStringIfExists;

//# sourceMappingURL=utils.cjs.map