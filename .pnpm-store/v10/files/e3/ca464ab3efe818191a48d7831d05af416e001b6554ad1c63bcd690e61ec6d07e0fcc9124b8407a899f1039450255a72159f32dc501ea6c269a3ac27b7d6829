import { SpanKind } from "@opentelemetry/api";
// src/services/s3.ts
var S3ServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const bucketName = request.commandInput?.Bucket;
		const spanKind = SpanKind.CLIENT;
		const spanAttributes = {};
		if (bucketName) spanAttributes["aws.s3.bucket"] = bucketName;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
export { S3ServiceExtension };

//# sourceMappingURL=s3.mjs.map