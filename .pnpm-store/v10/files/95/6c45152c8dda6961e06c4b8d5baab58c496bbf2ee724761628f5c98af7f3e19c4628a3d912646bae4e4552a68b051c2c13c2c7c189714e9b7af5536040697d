"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_sdk_node = require("@opentelemetry/sdk-node");
_opentelemetry_sdk_node = require_runtime.__toESM(_opentelemetry_sdk_node);
let _opentelemetry_core = require("@opentelemetry/core");
// src/register.ts
const logLevel = (0, _opentelemetry_core.getStringFromEnv)("OTEL_LOG_LEVEL");
if (logLevel != null) _opentelemetry_api.diag.setLogger(new _opentelemetry_api.DiagConsoleLogger(), { logLevel: (0, _opentelemetry_core.diagLogLevelFromString)(logLevel) });
const instrumentations = require_utils.getNodeAutoInstrumentations();
const resourceDetectors = require_utils.getResourceDetectorsFromEnv();
if (logLevel != null) _opentelemetry_api.diag.disable();
const sdk = new _opentelemetry_sdk_node.NodeSDK({
	instrumentations,
	resourceDetectors
});
try {
	sdk.start();
	_opentelemetry_api.diag.info("OpenTelemetry automatic instrumentation started successfully");
} catch (error) {
	_opentelemetry_api.diag.error("Error initializing OpenTelemetry SDK. Your application is not instrumented and will not produce telemetry", error);
}
async function shutdown() {
	try {
		await sdk.shutdown();
		_opentelemetry_api.diag.debug("OpenTelemetry SDK terminated");
	} catch (error) {
		_opentelemetry_api.diag.error("Error terminating OpenTelemetry SDK", error);
	}
}
process.on("SIGTERM", shutdown);
process.once("beforeExit", shutdown);

//# sourceMappingURL=register.cjs.map