"use strict";
const require_semconv = require("../semconv.cjs");
const require_semconv_obsolete = require("../semconv-obsolete.cjs");
const require_MessageAttributes = require("./MessageAttributes.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/sns.ts
const PHONE_NUMBER_DESTINATION = "phone_number";
const PHONE_NUMBER_VISIBLE_CHARACTERS = 3;
const PHONE_NUMBER_MASK = "******";
const MINIMUM_MASKED_PHONE_NUMBER_LENGTH = 10;
function maskPhoneNumber(phoneNumber) {
	const normalizedPhoneNumber = String(phoneNumber);
	if (normalizedPhoneNumber.length < MINIMUM_MASKED_PHONE_NUMBER_LENGTH) return PHONE_NUMBER_MASK;
	return `${normalizedPhoneNumber.slice(0, PHONE_NUMBER_VISIBLE_CHARACTERS)}${PHONE_NUMBER_MASK}${normalizedPhoneNumber.slice(-3)}`;
}
var SnsServiceExtension = class {
	requestPreSpanHook(request, config) {
		let spanKind = _opentelemetry_api.SpanKind.CLIENT;
		let spanName = `SNS ${request.commandName}`;
		const spanAttributes = { [require_semconv.ATTR_MESSAGING_SYSTEM]: "aws.sns" };
		if (request.commandName === "Publish") {
			spanKind = _opentelemetry_api.SpanKind.PRODUCER;
			spanAttributes[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION_KIND] = require_semconv_obsolete.MESSAGING_DESTINATION_KIND_VALUE_TOPIC;
			const { TopicArn, TargetArn, PhoneNumber } = request.commandInput;
			const destinationName = this.extractDestinationName(TopicArn, TargetArn, PhoneNumber);
			spanAttributes[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION] = destinationName;
			spanAttributes[require_semconv.ATTR_MESSAGING_DESTINATION_NAME] = TopicArn || TargetArn || destinationName;
			if (PhoneNumber && config.snsCaptureFullPhoneNumber === true) spanAttributes[require_semconv.ATTR_AWS_SNS_DESTINATION_PHONE_NUMBER] = String(PhoneNumber);
			spanName = `${PhoneNumber ? PHONE_NUMBER_DESTINATION : destinationName} send`;
		}
		const topicArn = request.commandInput?.TopicArn;
		if (topicArn) spanAttributes[require_semconv.ATTR_AWS_SNS_TOPIC_ARN] = topicArn;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	requestPostSpanHook(request) {
		if (request.commandName === "Publish") {
			const origMessageAttributes = request.commandInput["MessageAttributes"] ?? {};
			if (origMessageAttributes) request.commandInput["MessageAttributes"] = require_MessageAttributes.injectPropagationContext(origMessageAttributes);
		}
	}
	responseHook(response, span, tracer, config) {
		const topicArn = response.data?.TopicArn;
		if (topicArn) span.setAttribute(require_semconv.ATTR_AWS_SNS_TOPIC_ARN, topicArn);
	}
	extractDestinationName(topicArn, targetArn, phoneNumber) {
		if (topicArn || targetArn) {
			const arn = topicArn ?? targetArn;
			try {
				return arn.substring(arn.lastIndexOf(":") + 1);
			} catch (err) {
				return arn;
			}
		} else if (phoneNumber) return maskPhoneNumber(phoneNumber);
		else return "unknown";
	}
};
exports.SnsServiceExtension = SnsServiceExtension;

//# sourceMappingURL=sns.cjs.map