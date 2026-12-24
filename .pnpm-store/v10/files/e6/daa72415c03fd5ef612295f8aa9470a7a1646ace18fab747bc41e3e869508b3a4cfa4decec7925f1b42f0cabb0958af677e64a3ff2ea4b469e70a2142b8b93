"use strict";
const require_semconv = require("../semconv.cjs");
const require_semconv_obsolete = require("../semconv-obsolete.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/lambda.ts
var LambdaCommands = class {
	static Invoke = "Invoke";
};
var LambdaServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const functionName = this.extractFunctionName(request.commandInput);
		let spanAttributes = {};
		let spanName;
		switch (request.commandName) {
			case "Invoke":
				spanAttributes = {
					[require_semconv.ATTR_FAAS_INVOKED_NAME]: functionName,
					[require_semconv.ATTR_FAAS_INVOKED_PROVIDER]: "aws"
				};
				if (request.region) spanAttributes[require_semconv.ATTR_FAAS_INVOKED_REGION] = request.region;
				spanName = `${functionName} ${LambdaCommands.Invoke}`;
		}
		return {
			isIncoming: false,
			spanAttributes,
			spanKind: _opentelemetry_api.SpanKind.CLIENT,
			spanName
		};
	}
	requestPostSpanHook = (request) => {
		switch (request.commandName) {
			case LambdaCommands.Invoke: if (request.commandInput) request.commandInput.ClientContext = injectLambdaPropagationContext(request.commandInput.ClientContext);
		}
	};
	responseHook(response, span, tracer, config) {
		switch (response.request.commandName) {
			case LambdaCommands.Invoke: span.setAttribute(require_semconv_obsolete.ATTR_FAAS_EXECUTION, response.requestId);
		}
	}
	extractFunctionName = (commandInput) => {
		return commandInput?.FunctionName;
	};
};
const injectLambdaPropagationContext = (clientContext) => {
	try {
		const propagatedContext = {};
		_opentelemetry_api.propagation.inject(_opentelemetry_api.context.active(), propagatedContext);
		const parsedClientContext = clientContext ? JSON.parse(Buffer.from(clientContext, "base64").toString("utf8")) : {};
		const updatedClientContext = {
			...parsedClientContext,
			custom: {
				...parsedClientContext.custom,
				...propagatedContext
			}
		};
		const encodedClientContext = Buffer.from(JSON.stringify(updatedClientContext)).toString("base64");
		if (encodedClientContext.length > 3583) {
			_opentelemetry_api.diag.warn("lambda instrumentation: cannot set context propagation on lambda invoke parameters due to ClientContext length limitations.");
			return clientContext;
		}
		return encodedClientContext;
	} catch (e) {
		_opentelemetry_api.diag.debug("lambda instrumentation: failed to set context propagation on ClientContext", e);
		return clientContext;
	}
};
exports.LambdaServiceExtension = LambdaServiceExtension;

//# sourceMappingURL=lambda.cjs.map