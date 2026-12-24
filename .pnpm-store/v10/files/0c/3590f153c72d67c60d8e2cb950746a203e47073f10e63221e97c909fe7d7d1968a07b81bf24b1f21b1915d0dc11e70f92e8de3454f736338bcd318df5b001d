"use strict";
const require_semconv = require("../semconv.cjs");
const require_MessageAttributes = require("./MessageAttributes.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/services/sqs.ts
var SqsServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const queueUrl = this.extractQueueUrl(request.commandInput);
		const queueName = this.extractQueueNameFromUrl(queueUrl);
		let spanKind = _opentelemetry_api.SpanKind.CLIENT;
		let spanName;
		const spanAttributes = {
			[require_semconv.ATTR_MESSAGING_SYSTEM]: "aws_sqs",
			[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: queueName,
			[_opentelemetry_semantic_conventions.ATTR_URL_FULL]: queueUrl
		};
		let isIncoming = false;
		switch (request.commandName) {
			case "ReceiveMessage":
				isIncoming = true;
				spanKind = _opentelemetry_api.SpanKind.CONSUMER;
				spanName = `${queueName} receive`;
				spanAttributes[require_semconv.ATTR_MESSAGING_OPERATION_TYPE] = "receive";
				request.commandInput.MessageAttributeNames = require_MessageAttributes.addPropagationFieldsToAttributeNames(request.commandInput.MessageAttributeNames, _opentelemetry_api.propagation.fields());
				break;
			case "SendMessage":
			case "SendMessageBatch":
				spanKind = _opentelemetry_api.SpanKind.PRODUCER;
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
					if (origMessageAttributes) request.commandInput["MessageAttributes"] = require_MessageAttributes.injectPropagationContext(origMessageAttributes);
				}
				break;
			case "SendMessageBatch": {
				const entries = request.commandInput?.Entries;
				if (Array.isArray(entries)) entries.forEach((messageParams) => {
					messageParams.MessageAttributes = require_MessageAttributes.injectPropagationContext(messageParams.MessageAttributes ?? {});
				});
			}
		}
	};
	responseHook = (response, span, _tracer, config) => {
		switch (response.request.commandName) {
			case "SendMessage":
				span.setAttribute(require_semconv.ATTR_MESSAGING_MESSAGE_ID, response?.data?.MessageId);
				break;
			case "SendMessageBatch": break;
			case "ReceiveMessage": {
				const messages = response?.data?.Messages || [];
				span.setAttribute(require_semconv.ATTR_MESSAGING_BATCH_MESSAGE_COUNT, messages.length);
				for (const message of messages) {
					const propagatedContext = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, require_MessageAttributes.extractPropagationContext(message, config.sqsExtractContextPropagationFromPayload), require_MessageAttributes.contextGetter);
					const spanContext = _opentelemetry_api.trace.getSpanContext(propagatedContext);
					if (spanContext) span.addLink({
						context: spanContext,
						attributes: { [require_semconv.ATTR_MESSAGING_MESSAGE_ID]: message.MessageId }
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
exports.SqsServiceExtension = SqsServiceExtension;

//# sourceMappingURL=sqs.cjs.map