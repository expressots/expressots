"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
// src/utils.ts
/**
* Set error attributes on the span passed in params
* @param err the error that we use for filling the attributes
* @param span the span to be set
* @param nodeVersion the node version
*/
const setError = (err, span) => {
	const { message, name } = err;
	const attributes = {
		["dns.error_message"]: message,
		["dns.error_name"]: name
	};
	span.setAttributes(attributes);
	span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message
	});
};
/**
* Returns the family attribute name to be set on the span
* @param family `4` (ipv4) or `6` (ipv6). `0` means bug.
* @param [index] `4` (ipv4) or `6` (ipv6). `0` means bug.
*/
const getFamilyAttribute = (family, index) => {
	return index ? `peer[${index}].ipv${family}` : `peer.ipv${family}`;
};
/**
* Returns the span name
* @param funcName function name that is wrapped (e.g `lookup`)
* @param [service] e.g `http`
*/
const getOperationName = (funcName, service) => {
	return service ? `dns.${service}/${funcName}` : `dns.${funcName}`;
};
const setLookupAttributes = (span, address, family) => {
	const attributes = {};
	const isObject = typeof address === "object";
	let addresses = address;
	if (!isObject) addresses = [{
		address,
		family
	}];
	else if (!(addresses instanceof Array)) addresses = [{
		address: address.address,
		family: address.family
	}];
	addresses.forEach((_, i) => {
		const peerAttrFormat = getFamilyAttribute(_.family, i);
		attributes[peerAttrFormat] = _.address;
	});
	span.setAttributes(attributes);
};
/**
* Check whether the given obj match pattern
* @param constant e.g URL of request
* @param obj obj to inspect
* @param pattern Match pattern
*/
const satisfiesPattern = (constant, pattern) => {
	if (typeof pattern === "string") return pattern === constant;
	else if (pattern instanceof RegExp) return pattern.test(constant);
	else if (typeof pattern === "function") return pattern(constant);
	else throw new TypeError("Pattern is in unsupported datatype");
};
/**
* Check whether the given dns request is ignored by configuration
* It will not re-throw exceptions from `list` provided by the client
* @param constant e.g URL of request
* @param [list] List of ignore patterns
* @param [onException] callback for doing something when an exception has
*     occurred
*/
const isIgnored = (constant, list, onException) => {
	if (!list) return false;
	if (!Array.isArray(list)) list = [list];
	try {
		for (const pattern of list) if (satisfiesPattern(constant, pattern)) return true;
	} catch (e) {
		if (onException) onException(e);
	}
	return false;
};
exports.getFamilyAttribute = getFamilyAttribute;
exports.getOperationName = getOperationName;
exports.isIgnored = isIgnored;
exports.satisfiesPattern = satisfiesPattern;
exports.setError = setError;
exports.setLookupAttributes = setLookupAttributes;

//# sourceMappingURL=utils.cjs.map