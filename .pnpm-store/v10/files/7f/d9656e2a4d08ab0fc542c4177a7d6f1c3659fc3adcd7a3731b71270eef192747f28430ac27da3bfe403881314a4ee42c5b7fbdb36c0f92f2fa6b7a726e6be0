import { ATTR_FAAS_INVOKED_NAME, ATTR_FAAS_INVOKED_PROVIDER, ATTR_FAAS_INVOKED_REGION } from "../semconv.mjs";
import { ATTR_FAAS_EXECUTION } from "../semconv-obsolete.mjs";
import { SpanKind, context, diag, propagation } from "@opentelemetry/api";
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
					[ATTR_FAAS_INVOKED_NAME]: functionName,
					[ATTR_FAAS_INVOKED_PROVIDER]: "aws"
				};
				if (request.region) spanAttributes[ATTR_FAAS_INVOKED_REGION] = request.region;
				spanName = `${functionName} ${LambdaCommands.Invoke}`;
		}
		return {
			isIncoming: false,
			spanAttributes,
			spanKind: SpanKind.CLIENT,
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
			case LambdaCommands.Invoke: span.setAttribute(ATTR_FAAS_EXECUTION, response.requestId);
		}
	}
	extractFunctionName = (commandInput) => {
		return commandInput?.FunctionName;
	};
};
const injectLambdaPropagationContext = (clientContext) => {
	try {
		const propagatedContext = {};
		propagation.inject(context.active(), propagatedContext);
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
			diag.warn("lambda instrumentation: cannot set context propagation on lambda invoke parameters due to ClientContext length limitations.");
			return clientContext;
		}
		return encodedClientContext;
	} catch (e) {
		diag.debug("lambda instrumentation: failed to set context propagation on ClientContext", e);
		return clientContext;
	}
};
export { LambdaServiceExtension };

//# sourceMappingURL=lambda.mjs.map