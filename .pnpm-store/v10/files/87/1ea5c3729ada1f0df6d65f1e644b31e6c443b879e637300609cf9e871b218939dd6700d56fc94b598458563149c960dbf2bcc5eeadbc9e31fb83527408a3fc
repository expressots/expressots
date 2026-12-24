import { ATTR_MESSAGING_BATCH_MESSAGE_COUNT, ATTR_MESSAGING_DESTINATION_NAME, ATTR_MESSAGING_MESSAGE_ID, ATTR_MESSAGING_OPERATION_TYPE, ATTR_MESSAGING_SYSTEM } from "../semconv.mjs";
import { addPropagationFieldsToAttributeNames, contextGetter, extractPropagationContext, injectPropagationContext } from "./MessageAttributes.mjs";
import { ROOT_CONTEXT, SpanKind, propagation, trace } from "@opentelemetry/api";
import { ATTR_URL_FULL } from "@opentelemetry/semantic-conventions";
// src/services/sqs.ts
var SqsServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const queueUrl = this.extractQueueUrl(request.commandInput);
		const queueName = this.extractQueueNameFromUrl(queueUrl);
		let spanKind = SpanKind.CLIENT;
		let spanName;
		const spanAttributes = {
			[ATTR_MESSAGING_SYSTEM]: "aws_sqs",
			[ATTR_MESSAGING_DESTINATION_NAME]: queueName,
			[ATTR_URL_FULL]: queueUrl
		};
		let isIncoming = false;
		switch (request.commandName) {
			case "ReceiveMessage":
				isIncoming = true;
				spanKind = SpanKind.CONSUMER;
				spanName = `${queueName} receive`;
				spanAttributes[ATTR_MESSAGING_OPERATION_TYPE] = "receive";
				request.commandInput.MessageAttributeNames = addPropagationFieldsToAttributeNames(request.commandInput.MessageAttributeNames, propagation.fields());
				break;
			case "SendMessage":
			case "SendMessageBatch":
				spanKind = SpanKind.PRODUCER;
				spanName = `${queueName} send`;
		}
		return {
			isIncoming,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	requestPostSpanHook = (request) => {
		switch (request.commandName) {
			case "SendMessage":
				{
					const origMessageAttributes = request.commandInput["MessageAttributes"] ?? {};
					if (origMessageAttributes) request.commandInput["MessageAttributes"] = injectPropagationContext(origMessageAttributes);
				}
				break;
			case "SendMessageBatch": {
				const entries = request.commandInput?.Entries;
				if (Array.isArray(entries)) entries.forEach((messageParams) => {
					messageParams.MessageAttributes = injectPropagationContext(messageParams.MessageAttributes ?? {});
				});
			}
		}
	};
	responseHook = (response, span, _tracer, config) => {
		switch (response.request.commandName) {
			case "SendMessage":
				span.setAttribute(ATTR_MESSAGING_MESSAGE_ID, response?.data?.MessageId);
				break;
			case "SendMessageBatch": break;
			case "ReceiveMessage": {
				const messages = response?.data?.Messages || [];
				span.setAttribute(ATTR_MESSAGING_BATCH_MESSAGE_COUNT, messages.length);
				for (const message of messages) {
					const propagatedContext = propagation.extract(ROOT_CONTEXT, extractPropagationContext(message, config.sqsExtractContextPropagationFromPayload), contextGetter);
					const spanContext = trace.getSpanContext(propagatedContext);
					if (spanContext) span.addLink({
						context: spanContext,
						attributes: { [ATTR_MESSAGING_MESSAGE_ID]: message.MessageId }
					});
				}
				break;
			}
		}
	};
	extractQueueUrl = (commandInput) => {
		return commandInput?.QueueUrl;
	};
	extractQueueNameFromUrl = (queueUrl) => {
		if (!queueUrl) return void 0;
		const segments = queueUrl.split("/");
		if (segments.length === 0) return void 0;
		return segments[segments.length - 1];
	};
};
export { SqsServiceExtension };

//# sourceMappingURL=sqs.mjs.map