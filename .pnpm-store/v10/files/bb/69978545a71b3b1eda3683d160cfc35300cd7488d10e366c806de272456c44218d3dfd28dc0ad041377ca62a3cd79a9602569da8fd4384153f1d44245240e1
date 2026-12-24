import { getNodeAutoInstrumentations, getResourceDetectorsFromEnv } from "./utils.mjs";
import { DiagConsoleLogger, diag } from "@opentelemetry/api";
import * as opentelemetry from "@opentelemetry/sdk-node";
import { diagLogLevelFromString, getStringFromEnv } from "@opentelemetry/core";
// src/register.ts
const logLevel = getStringFromEnv("OTEL_LOG_LEVEL");
if (logLevel != null) diag.setLogger(new DiagConsoleLogger(), { logLevel: diagLogLevelFromString(logLevel) });
const instrumentations = getNodeAutoInstrumentations();
const resourceDetectors = getResourceDetectorsFromEnv();
if (logLevel != null) diag.disable();
const sdk = new opentelemetry.NodeSDK({
	instrumentations,
	resourceDetectors
});
try {
	sdk.start();
	diag.info("OpenTelemetry automatic instrumentation started successfully");
} catch (error) {
	diag.error("Error initializing OpenTelemetry SDK. Your application is not instrumented and will not produce telemetry", error);
}
async function shutdown() {
	try {
		await sdk.shutdown();
		diag.debug("OpenTelemetry SDK terminated");
	} catch (error) {
		diag.error("Error terminating OpenTelemetry SDK", error);
	}
}
process.on("SIGTERM", shutdown);
process.once("beforeExit", shutdown);
export {};

//# sourceMappingURL=register.mjs.map