let _opentelemetry_api = require("@opentelemetry/api");
// src/logging-response-handler.ts
function isPartialSuccessResponse(response) {
	return Object.prototype.hasOwnProperty.call(response, "partialSuccess");
}
/**
* Default response handler that logs a partial success to the console.
*/
function createLoggingPartialSuccessResponseHandler() {
	return { handleResponse(response) {
		if (response == null || !isPartialSuccessResponse(response) || response.partialSuccess == null || Object.keys(response.partialSuccess).length === 0) return;
		_opentelemetry_api.diag.warn("Received Partial Success response:", JSON.stringify(response.partialSuccess));
	} };
}
exports.createLoggingPartialSuccessResponseHandler = createLoggingPartialSuccessResponseHandler;

//# sourceMappingURL=logging-response-handler.cjs.map