import { ATTR_RPC_METHOD, ATTR_RPC_SERVICE, ATTR_RPC_SYSTEM } from "./semconv.mjs";
import { context } from "@opentelemetry/api";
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
		[ATTR_RPC_SYSTEM]: "aws-api",
		[ATTR_RPC_METHOD]: normalizedRequest.commandName,
		[ATTR_RPC_SERVICE]: normalizedRequest.serviceName,
		["cloud.region"]: normalizedRequest.region
	};
};
const bindPromise = (target, contextForCallbacks, rebindCount = 1) => {
	const origThen = target.then;
	target.then = function(onFulfilled, onRejected) {
		const newOnFulfilled = context.bind(contextForCallbacks, onFulfilled);
		const newOnRejected = context.bind(contextForCallbacks, onRejected);
		const patchedPromise = origThen.call(this, newOnFulfilled, newOnRejected);
		return rebindCount > 1 ? bindPromise(patchedPromise, contextForCallbacks, rebindCount - 1) : patchedPromise;
	};
	return target;
};
export { bindPromise, extractAttributesFromNormalizedRequest, normalizeV3Request, removeSuffixFromStringIfExists };

//# sourceMappingURL=utils.mjs.map