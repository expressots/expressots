import { ATTR_AWS_SECRETSMANAGER_SECRET_ARN } from "../semconv.mjs";
import { SpanKind } from "@opentelemetry/api";
// src/services/secretsmanager.ts
var SecretsManagerServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const secretId = request.commandInput?.SecretId;
		const spanKind = SpanKind.CLIENT;
		let spanName;
		const spanAttributes = {};
		if (typeof secretId === "string" && secretId.startsWith("arn:aws:secretsmanager:")) spanAttributes[ATTR_AWS_SECRETSMANAGER_SECRET_ARN] = secretId;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	responseHook(response, span, tracer, config) {
		const secretArn = response.data?.ARN;
		if (secretArn) span.setAttribute(ATTR_AWS_SECRETSMANAGER_SECRET_ARN, secretArn);
	}
};
export { SecretsManagerServiceExtension };

//# sourceMappingURL=secretsmanager.mjs.map