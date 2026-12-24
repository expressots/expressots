import { ATTR_AWS_SNS_DESTINATION_PHONE_NUMBER, ATTR_AWS_SNS_TOPIC_ARN, ATTR_MESSAGING_DESTINATION_NAME, ATTR_MESSAGING_SYSTEM } from "../semconv.mjs";
import { ATTR_MESSAGING_DESTINATION, ATTR_MESSAGING_DESTINATION_KIND, MESSAGING_DESTINATION_KIND_VALUE_TOPIC } from "../semconv-obsolete.mjs";
import { injectPropagationContext } from "./MessageAttributes.mjs";
import { SpanKind } from "@opentelemetry/api";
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
		let spanKind = SpanKind.CLIENT;
		let spanName = `SNS ${request.commandName}`;
		const spanAttributes = { [ATTR_MESSAGING_SYSTEM]: "aws.sns" };
		if (request.commandName === "Publish") {
			spanKind = SpanKind.PRODUCER;
			spanAttributes[ATTR_MESSAGING_DESTINATION_KIND] = MESSAGING_DESTINATION_KIND_VALUE_TOPIC;
			const { TopicArn, TargetArn, PhoneNumber } = request.commandInput;
			const destinationName = this.extractDestinationName(TopicArn, TargetArn, PhoneNumber);
			spanAttributes[ATTR_MESSAGING_DESTINATION] = destinationName;
			spanAttributes[ATTR_MESSAGING_DESTINATION_NAME] = TopicArn || TargetArn || destinationName;
			if (PhoneNumber && config.snsCaptureFullPhoneNumber === true) spanAttributes[ATTR_AWS_SNS_DESTINATION_PHONE_NUMBER] = String(PhoneNumber);
			spanName = `${PhoneNumber ? PHONE_NUMBER_DESTINATION : destinationName} send`;
		}
		const topicArn = request.commandInput?.TopicArn;
		if (topicArn) spanAttributes[ATTR_AWS_SNS_TOPIC_ARN] = topicArn;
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
			if (origMessageAttributes) request.commandInput["MessageAttributes"] = injectPropagationContext(origMessageAttributes);
		}
	}
	responseHook(response, span, tracer, config) {
		const topicArn = response.data?.TopicArn;
		if (topicArn) span.setAttribute(ATTR_AWS_SNS_TOPIC_ARN, topicArn);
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
export { SnsServiceExtension };

//# sourceMappingURL=sns.mjs.map