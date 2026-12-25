import { SpanKind } from "@opentelemetry/api";
// src/services/kinesis.ts
var KinesisServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const streamName = request.commandInput?.StreamName;
		const spanKind = SpanKind.CLIENT;
		const spanAttributes = {};
		if (streamName) spanAttributes["aws.kinesis.stream.name"] = streamName;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
export { KinesisServiceExtension };

//# sourceMappingURL=kinesis.mjs.map