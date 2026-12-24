"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/s3.ts
var S3ServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const bucketName = request.commandInput?.Bucket;
		const spanKind = _opentelemetry_api.SpanKind.CLIENT;
		const spanAttributes = {};
		if (bucketName) spanAttributes["aws.s3.bucket"] = bucketName;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
exports.S3ServiceExtension = S3ServiceExtension;

//# sourceMappingURL=s3.cjs.map