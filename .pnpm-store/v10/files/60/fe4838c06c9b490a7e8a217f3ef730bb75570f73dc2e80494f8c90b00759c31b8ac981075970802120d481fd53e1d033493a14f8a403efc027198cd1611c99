"use strict";
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/secretsmanager.ts
var SecretsManagerServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const secretId = request.commandInput?.SecretId;
		const spanKind = _opentelemetry_api.SpanKind.CLIENT;
		let spanName;
		const spanAttributes = {};
		if (typeof secretId === "string" && secretId.startsWith("arn:aws:secretsmanager:")) spanAttributes[require_semconv.ATTR_AWS_SECRETSMANAGER_SECRET_ARN] = secretId;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	responseHook(response, span, tracer, config) {
		const secretArn = response.data?.ARN;
		if (secretArn) span.setAttribute(require_semconv.ATTR_AWS_SECRETSMANAGER_SECRET_ARN, secretArn);
	}
};
exports.SecretsManagerServiceExtension = SecretsManagerServiceExtension;

//# sourceMappingURL=secretsmanager.cjs.map