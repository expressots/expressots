import { context, diag, propagation } from "@opentelemetry/api";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator, getNumberFromEnv, getStringFromEnv, getStringListFromEnv } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { OTLPTraceExporter as OTLPTraceExporter$1 } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPTraceExporter as OTLPTraceExporter$2 } from "@opentelemetry/exporter-trace-otlp-grpc";
import { ZipkinExporter } from "@opentelemetry/exporter-zipkin";
import { envDetector, hostDetector, osDetector, processDetector, serviceInstanceIdDetector } from "@opentelemetry/resources";
import { ConsoleSpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { B3InjectEncoding, B3Propagator } from "@opentelemetry/propagator-b3";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { ConsoleMetricExporter, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { OTLPMetricExporter as OTLPMetricExporter$1 } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPMetricExporter as OTLPMetricExporter$2 } from "@opentelemetry/exporter-metrics-otlp-proto";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { createBatchSpanProcessorFromEnv } from "./create-from-env.mjs";
// src/utils.ts
const RESOURCE_DETECTOR_ENVIRONMENT = "env";
const RESOURCE_DETECTOR_HOST = "host";
const RESOURCE_DETECTOR_OS = "os";
const RESOURCE_DETECTOR_PROCESS = "process";
const RESOURCE_DETECTOR_SERVICE_INSTANCE_ID = "serviceinstance";
function getResourceDetectorsFromEnv() {
	const resourceDetectors = /* @__PURE__ */ new Map([
		[RESOURCE_DETECTOR_HOST, hostDetector],
		[RESOURCE_DETECTOR_OS, osDetector],
		[RESOURCE_DETECTOR_SERVICE_INSTANCE_ID, serviceInstanceIdDetector],
		[RESOURCE_DETECTOR_PROCESS, processDetector],
		[RESOURCE_DETECTOR_ENVIRONMENT, envDetector]
	]);
	const resourceDetectorsFromEnv = getStringListFromEnv("OTEL_NODE_RESOURCE_DETECTORS") ?? ["all"];
	if (resourceDetectorsFromEnv.includes("all")) return [...resourceDetectors.values()].flat();
	if (resourceDetectorsFromEnv.includes("none")) return [];
	return resourceDetectorsFromEnv.flatMap((detector) => {
		const resourceDetector = resourceDetectors.get(detector);
		if (!resourceDetector) diag.warn(`Invalid resource detector "${detector}" specified in the environment variable OTEL_NODE_RESOURCE_DETECTORS`);
		return resourceDetector || [];
	});
}
function getOtlpProtocolFromEnv() {
	return getStringFromEnv("OTEL_EXPORTER_OTLP_TRACES_PROTOCOL") ?? getStringFromEnv("OTEL_EXPORTER_OTLP_PROTOCOL") ?? "http/protobuf";
}
function getOtlpExporterFromEnv() {
	const protocol = getOtlpProtocolFromEnv();
	switch (protocol) {
		case "grpc": return new OTLPTraceExporter$2();
		case "http/json": return new OTLPTraceExporter$1();
		case "http/protobuf": return new OTLPTraceExporter();
		default:
			diag.warn(`Unsupported OTLP traces protocol: ${protocol}. Using http/protobuf.`);
			return new OTLPTraceExporter();
	}
}
function getSpanProcessorsFromEnv(selfObsMeterProvider) {
	const exportersMap = /* @__PURE__ */ new Map([
		["otlp", () => getOtlpExporterFromEnv()],
		["zipkin", () => new ZipkinExporter()],
		["console", () => new ConsoleSpanExporter()]
	]);
	const exporters = [];
	const processors = [];
	let traceExportersList = Array.from(new Set(getStringListFromEnv("OTEL_TRACES_EXPORTER"))).filter((s) => s !== "null");
	if (traceExportersList[0] === "none") {
		diag.warn("OTEL_TRACES_EXPORTER contains \"none\". SDK will not be initialized.");
		return [];
	}
	if (traceExportersList.length === 0) {
		diag.debug("OTEL_TRACES_EXPORTER is empty. Using default otlp exporter.");
		traceExportersList = ["otlp"];
	} else if (traceExportersList.length > 1 && traceExportersList.includes("none")) {
		diag.warn("OTEL_TRACES_EXPORTER contains \"none\" along with other exporters. Using default otlp exporter.");
		traceExportersList = ["otlp"];
	}
	for (const name of traceExportersList) {
		const exporter = exportersMap.get(name)?.();
		if (exporter) exporters.push(exporter);
		else diag.warn(`Unrecognized OTEL_TRACES_EXPORTER value: ${name}.`);
	}
	for (const exp of exporters) if (exp instanceof ConsoleSpanExporter) processors.push(new SimpleSpanProcessor({
		exporter: exp,
		selfObsMeterProvider
	}));
	else processors.push(createBatchSpanProcessorFromEnv(exp, selfObsMeterProvider));
	if (exporters.length === 0) diag.warn("Unable to set up trace exporter(s) due to invalid exporter and/or protocol values.");
	return processors;
}
/**
* Get a propagator as defined by environment variables
*/
function getPropagatorFromEnv() {
	const propagatorsEnvVarValue = getStringListFromEnv("OTEL_PROPAGATORS");
	if (propagatorsEnvVarValue == null) return;
	if (propagatorsEnvVarValue.includes("none")) return null;
	const propagatorsFactory = /* @__PURE__ */ new Map([
		["tracecontext", () => new W3CTraceContextPropagator()],
		["baggage", () => new W3CBaggagePropagator()],
		["b3", () => new B3Propagator()],
		["b3multi", () => new B3Propagator({ injectEncoding: B3InjectEncoding.MULTI_HEADER })]
	]);
	const uniquePropagatorNames = Array.from(new Set(propagatorsEnvVarValue));
	const validPropagators = [];
	uniquePropagatorNames.forEach((name) => {
		const propagator = propagatorsFactory.get(name)?.();
		if (!propagator) {
			diag.warn(`Propagator "${name}" requested through environment variable is unavailable.`);
			return;
		}
		validPropagators.push(propagator);
	});
	if (validPropagators.length === 0) return null;
	else if (uniquePropagatorNames.length === 1) return validPropagators[0];
	else return new CompositePropagator({ propagators: validPropagators });
}
function setupContextManager(contextManager) {
	if (contextManager === null) return;
	if (contextManager === void 0) {
		const defaultContextManager = new AsyncLocalStorageContextManager();
		defaultContextManager.enable();
		context.setGlobalContextManager(defaultContextManager);
		return;
	}
	contextManager.enable();
	context.setGlobalContextManager(contextManager);
}
function setupPropagator(propagator) {
	if (propagator === null) return;
	if (propagator === void 0) {
		propagation.setGlobalPropagator(new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()] }));
		return;
	}
	propagation.setGlobalPropagator(propagator);
}
function getNonNegativeNumberFromEnv(envVarName) {
	const value = getNumberFromEnv(envVarName);
	if (value != null && value <= 0) {
		diag.warn(`${envVarName} (${value}) is invalid, expected number greater than 0, using default.`);
		return;
	}
	return value;
}
function getPeriodicExportingMetricReaderFromEnv(exporter) {
	const defaultTimeoutMillis = 3e4;
	const defaultIntervalMillis = 6e4;
	const rawExportIntervalMillis = getNonNegativeNumberFromEnv("OTEL_METRIC_EXPORT_INTERVAL");
	const rawExportTimeoutMillis = getNonNegativeNumberFromEnv("OTEL_METRIC_EXPORT_TIMEOUT");
	const exportIntervalMillis = rawExportIntervalMillis ?? defaultIntervalMillis;
	let exportTimeoutMillis = rawExportTimeoutMillis ?? defaultTimeoutMillis;
	if (exportTimeoutMillis > exportIntervalMillis) {
		const timeoutSource = rawExportTimeoutMillis != null ? rawExportTimeoutMillis.toString() : `${defaultTimeoutMillis}, default`;
		const intervalSource = rawExportIntervalMillis != null ? rawExportIntervalMillis.toString() : `${defaultIntervalMillis}, default`;
		const bothSetByUser = rawExportTimeoutMillis != null && rawExportIntervalMillis != null;
		const logMessage = `OTEL_METRIC_EXPORT_TIMEOUT (${timeoutSource}) is greater than OTEL_METRIC_EXPORT_INTERVAL (${intervalSource}). Clamping timeout to interval value.`;
		if (bothSetByUser) diag.warn(logMessage);
		else diag.info(logMessage);
		exportTimeoutMillis = exportIntervalMillis;
	}
	return new PeriodicExportingMetricReader({
		exportTimeoutMillis,
		exportIntervalMillis,
		exporter
	});
}
function getOtlpMetricExporterFromEnv() {
	const protocol = (getStringFromEnv("OTEL_EXPORTER_OTLP_METRICS_PROTOCOL") ?? getStringFromEnv("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
	switch (protocol) {
		case "grpc": return new OTLPMetricExporter();
		case "http/json": return new OTLPMetricExporter$1();
		case "http/protobuf": return new OTLPMetricExporter$2();
	}
	diag.warn(`Unsupported OTLP metrics protocol: "${protocol}". Using http/protobuf.`);
	return new OTLPMetricExporter$2();
}
/**
*
* @returns MetricReader[] if appropriate environment variables are configured
*/
function getMetricReadersFromEnv() {
	const metricReaders = [];
	const enabledExporters = Array.from(new Set(getStringListFromEnv("OTEL_METRICS_EXPORTER") ?? []));
	if (enabledExporters.length === 0) {
		diag.debug("OTEL_METRICS_EXPORTER is empty. Using default otlp exporter.");
		enabledExporters.push("otlp");
	}
	if (enabledExporters.includes("none")) {
		diag.info("OTEL_METRICS_EXPORTER contains \"none\". Metric provider will not be initialized.");
		return metricReaders;
	}
	enabledExporters.forEach((exporter) => {
		if (exporter === "otlp") metricReaders.push(getPeriodicExportingMetricReaderFromEnv(getOtlpMetricExporterFromEnv()));
		else if (exporter === "console") metricReaders.push(new PeriodicExportingMetricReader({ exporter: new ConsoleMetricExporter() }));
		else if (exporter === "prometheus") metricReaders.push(new PrometheusExporter({
			host: getStringFromEnv("OTEL_EXPORTER_PROMETHEUS_HOST"),
			port: getNumberFromEnv("OTEL_EXPORTER_PROMETHEUS_PORT")
		}));
		else diag.warn(`Unsupported OTEL_METRICS_EXPORTER value: "${exporter}". Supported values are: otlp, console, prometheus, none.`);
	});
	return metricReaders;
}
/**
* Get LoggerProviderConfig from environment variables.
*/
function getLoggerProviderConfigFromEnv() {
	return { logRecordLimits: {
		attributeCountLimit: getNonNegativeNumberFromEnv("OTEL_LOGRECORD_ATTRIBUTE_COUNT_LIMIT") ?? getNonNegativeNumberFromEnv("OTEL_ATTRIBUTE_COUNT_LIMIT"),
		attributeValueLengthLimit: getNonNegativeNumberFromEnv("OTEL_LOGRECORD_ATTRIBUTE_VALUE_LENGTH_LIMIT") ?? getNonNegativeNumberFromEnv("OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT")
	} };
}
/**
* Get configuration for BatchLogRecordProcessor from environment variables.
*/
function getBatchLogRecordProcessorConfigFromEnv() {
	return {
		maxQueueSize: getNonNegativeNumberFromEnv("OTEL_BLRP_MAX_QUEUE_SIZE"),
		scheduledDelayMillis: getNonNegativeNumberFromEnv("OTEL_BLRP_SCHEDULE_DELAY"),
		exportTimeoutMillis: getNonNegativeNumberFromEnv("OTEL_BLRP_EXPORT_TIMEOUT"),
		maxExportBatchSize: getNonNegativeNumberFromEnv("OTEL_BLRP_MAX_EXPORT_BATCH_SIZE")
	};
}
function getBatchLogRecordProcessorFromEnv(exporter, selfObsMeterProvider) {
	return new BatchLogRecordProcessor({
		exporter,
		selfObsMeterProvider,
		...getBatchLogRecordProcessorConfigFromEnv()
	});
}
export { getBatchLogRecordProcessorConfigFromEnv, getBatchLogRecordProcessorFromEnv, getLoggerProviderConfigFromEnv, getMetricReadersFromEnv, getNonNegativeNumberFromEnv, getOtlpMetricExporterFromEnv, getOtlpProtocolFromEnv, getPeriodicExportingMetricReaderFromEnv, getPropagatorFromEnv, getResourceDetectorsFromEnv, getSpanProcessorsFromEnv, setupContextManager, setupPropagator };

//# sourceMappingURL=utils.mjs.map