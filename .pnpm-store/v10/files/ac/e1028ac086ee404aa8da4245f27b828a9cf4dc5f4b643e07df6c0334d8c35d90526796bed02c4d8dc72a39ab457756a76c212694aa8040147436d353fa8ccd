"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/kinesis.ts
var KinesisServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const streamName = request.commandInput?.StreamName;
		const spanKind = _opentelemetry_api.SpanKind.CLIENT;
		const spanAttributes = {};
		if (streamName) spanAttributes["aws.kinesis.stream.name"] = streamName;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
exports.KinesisServiceExtension = KinesisServiceExtension;

//# sourceMappingURL=kinesis.cjs.map