"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
var ContextSetter = class {
	set(carrier, key, value) {
		if (value.length === 0) return;
		carrier[key] = {
			DataType: "String",
			StringValue: value
		};
	}
};
const contextSetter = new ContextSetter();
var ContextGetter = class {
	keys(carrier) {
		if (carrier == null) return [];
		return Object.keys(carrier);
	}
	get(carrier, key) {
		return carrier?.[key]?.StringValue || carrier?.[key]?.Value;
	}
};
const contextGetter = new ContextGetter();
const injectPropagationContext = (attributesMap) => {
	const attributes = attributesMap ?? {};
	const propagationAttributes = {};
	_opentelemetry_api.propagation.inject(_opentelemetry_api.context.active(), propagationAttributes, contextSetter);
	if ((/* @__PURE__ */ new Set([...Object.keys(attributes), ...Object.keys(propagationAttributes)])).size <= 10) Object.assign(attributes, propagationAttributes);
	else _opentelemetry_api.diag.warn("aws-sdk instrumentation: cannot set context propagation on SQS/SNS message due to maximum amount of MessageAttributes");
	return attributes;
};
const extractPropagationContext = (message, sqsExtractContextPropagationFromPayload) => {
	const propagationFields = _opentelemetry_api.propagation.fields();
	if (Object.keys(message.MessageAttributes || []).some((attr) => propagationFields.includes(attr))) return message.MessageAttributes;
	else if (sqsExtractContextPropagationFromPayload && message.Body) try {
		return JSON.parse(message.Body).MessageAttributes;
	} catch {
		_opentelemetry_api.diag.debug("failed to parse SQS payload to extract context propagation, trace might be incomplete.");
	}
};
const addPropagationFieldsToAttributeNames = (messageAttributeNames = [], propagationFields) => {
	return messageAttributeNames.length ? Array.from(/* @__PURE__ */ new Set([...messageAttributeNames, ...propagationFields])) : propagationFields;
};
exports.addPropagationFieldsToAttributeNames = addPropagationFieldsToAttributeNames;
exports.contextGetter = contextGetter;
exports.contextSetter = contextSetter;
exports.extractPropagationContext = extractPropagationContext;
exports.injectPropagationContext = injectPropagationContext;

//# sourceMappingURL=MessageAttributes.cjs.map