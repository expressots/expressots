let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_exporter_trace_otlp_proto = require("@opentelemetry/exporter-trace-otlp-proto");
let _opentelemetry_exporter_trace_otlp_http = require("@opentelemetry/exporter-trace-otlp-http");
let _opentelemetry_exporter_trace_otlp_grpc = require("@opentelemetry/exporter-trace-otlp-grpc");
let _opentelemetry_exporter_zipkin = require("@opentelemetry/exporter-zipkin");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_sdk_trace = require("@opentelemetry/sdk-trace");
let _opentelemetry_propagator_b3 = require("@opentelemetry/propagator-b3");
let _opentelemetry_context_async_hooks = require("@opentelemetry/context-async-hooks");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
let _opentelemetry_exporter_metrics_otlp_grpc = require("@opentelemetry/exporter-metrics-otlp-grpc");
let _opentelemetry_exporter_metrics_otlp_http = require("@opentelemetry/exporter-metrics-otlp-http");
let _opentelemetry_exporter_metrics_otlp_proto = require("@opentelemetry/exporter-metrics-otlp-proto");
let _opentelemetry_exporter_prometheus = require("@opentelemetry/exporter-prometheus");
let _opentelemetry_sdk_logs = require("@opentelemetry/sdk-logs");
const require_create_from_env = require("./create-from-env.cjs");
// src/utils.ts
const RESOURCE_DETECTOR_ENVIRONMENT = "env";
const RESOURCE_DETECTOR_HOST = "host";
const RESOURCE_DETECTOR_OS = "os";
const RESOURCE_DETECTOR_PROCESS = "process";
const RESOURCE_DETECTOR_SERVICE_INSTANCE_ID = "serviceinstance";
function getResourceDetectorsFromEnv() {
	const resourceDetectors = /* @__PURE__ */ new Map([
		[RESOURCE_DETECTOR_HOST, _opentelemetry_resources.hostDetector],
		[RESOURCE_DETECTOR_OS, _opentelemetry_resources.osDetector],
		[RESOURCE_DETECTOR_SERVICE_INSTANCE_ID, _opentelemetry_resources.serviceInstanceIdDetector],
		[RESOURCE_DETECTOR_PROCESS, _opentelemetry_resources.processDetector],
		[RESOURCE_DETECTOR_ENVIRONMENT, _opentelemetry_resources.envDetector]
	]);
	const resourceDetectorsFromEnv = (0, _opentelemetry_core.getStringListFromEnv)("OTEL_NODE_RESOURCE_DETECTORS") ?? ["all"];
	if (resourceDetectorsFromEnv.includes("all")) return [...resourceDetectors.values()].flat();
	if (resourceDetectorsFromEnv.includes("none")) return [];
	return resourceDetectorsFromEnv.flatMap((detector) => {
		const resourceDetector = resourceDetectors.get(detector);
		if (!resourceDetector) _opentelemetry_api.diag.warn(`Invalid resource detector "${detector}" specified in the environment variable OTEL_NODE_RESOURCE_DETECTORS`);
		return resourceDetector || [];
	});
}
function getOtlpProtocolFromEnv() {
	return (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_TRACES_PROTOCOL") ?? (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_PROTOCOL") ?? "http/protobuf";
}
function getOtlpExporterFromEnv() {
	const protocol = getOtlpProtocolFromEnv();
	switch (protocol) {
		case "grpc": return new _opentelemetry_exporter_trace_otlp_grpc.OTLPTraceExporter();
		case "http/json": return new _opentelemetry_exporter_trace_otlp_http.OTLPTraceExporter();
		case "http/protobuf": return new _opentelemetry_exporter_trace_otlp_proto.OTLPTraceExporter();
		default:
			_opentelemetry_api.diag.warn(`Unsupported OTLP traces protocol: ${protocol}. Using http/protobuf.`);
			return new _opentelemetry_exporter_trace_otlp_proto.OTLPTraceExporter();
	}
}
function getSpanProcessorsFromEnv(selfObsMeterProvider) {
	const exportersMap = /* @__PURE__ */ new Map([
		["otlp", () => getOtlpExporterFromEnv()],
		["zipkin", () => new _opentelemetry_exporter_zipkin.ZipkinExporter()],
		["console", () => new _opentelemetry_sdk_trace.ConsoleSpanExporter()]
	]);
	const exporters = [];
	const processors = [];
	let traceExportersList = Array.from(new Set((0, _opentelemetry_core.getStringListFromEnv)("OTEL_TRACES_EXPORTER"))).filter((s) => s !== "null");
	if (traceExportersList[0] === "none") {
		_opentelemetry_api.diag.warn("OTEL_TRACES_EXPORTER contains \"none\". SDK will not be initialized.");
		return [];
	}
	if (traceExportersList.length === 0) {
		_opentelemetry_api.diag.debug("OTEL_TRACES_EXPORTER is empty. Using default otlp exporter.");
		traceExportersList = ["otlp"];
	} else if (traceExportersList.length > 1 && traceExportersList.includes("none")) {
		_opentelemetry_api.diag.warn("OTEL_TRACES_EXPORTER contains \"none\" along with other exporters. Using default otlp exporter.");
		traceExportersList = ["otlp"];
	}
	for (const name of traceExportersList) {
		const exporter = exportersMap.get(name)?.();
		if (exporter) exporters.push(exporter);
		else _opentelemetry_api.diag.warn(`Unrecognized OTEL_TRACES_EXPORTER value: ${name}.`);
	}
	for (const exp of exporters) if (exp instanceof _opentelemetry_sdk_trace.ConsoleSpanExporter) processors.push(new _opentelemetry_sdk_trace.SimpleSpanProcessor({
		exporter: exp,
		selfObsMeterProvider
	}));
	else processors.push(require_create_from_env.createBatchSpanProcessorFromEnv(exp, selfObsMeterProvider));
	if (exporters.length === 0) _opentelemetry_api.diag.warn("Unable to set up trace exporter(s) due to invalid exporter and/or protocol values.");
	return processors;
}
/**
* Get a propagator as defined by environment variables
*/
function getPropagatorFromEnv() {
	const propagatorsEnvVarValue = (0, _opentelemetry_core.getStringListFromEnv)("OTEL_PROPAGATORS");
	if (propagatorsEnvVarValue == null) return;
	if (propagatorsEnvVarValue.includes("none")) return null;
	const propagatorsFactory = /* @__PURE__ */ new Map([
		["tracecontext", () => new _opentelemetry_core.W3CTraceContextPropagator()],
		["baggage", () => new _opentelemetry_core.W3CBaggagePropagator()],
		["b3", () => new _opentelemetry_propagator_b3.B3Propagator()],
		["b3multi", () => new _opentelemetry_propagator_b3.B3Propagator({ injectEncoding: _opentelemetry_propagator_b3.B3InjectEncoding.MULTI_HEADER })]
	]);
	const uniquePropagatorNames = Array.from(new Set(propagatorsEnvVarValue));
	const validPropagators = [];
	uniquePropagatorNames.forEach((name) => {
		const propagator = propagatorsFactory.get(name)?.();
		if (!propagator) {
			_opentelemetry_api.diag.warn(`Propagator "${name}" requested through environment variable is unavailable.`);
			return;
		}
		validPropagators.push(propagator);
	});
	if (validPropagators.length === 0) return null;
	else if (uniquePropagatorNames.length === 1) return validPropagators[0];
	else return new _opentelemetry_core.CompositePropagator({ propagators: validPropagators });
}
function setupContextManager(contextManager) {
	if (contextManager === null) return;
	if (contextManager === void 0) {
		const defaultContextManager = new _opentelemetry_context_async_hooks.AsyncLocalStorageContextManager();
		defaultContextManager.enable();
		_opentelemetry_api.context.setGlobalContextManager(defaultContextManager);
		return;
	}
	contextManager.enable();
	_opentelemetry_api.context.setGlobalContextManager(contextManager);
}
function setupPropagator(propagator) {
	if (propagator === null) return;
	if (propagator === void 0) {
		_opentelemetry_api.propagation.setGlobalPropagator(new _opentelemetry_core.CompositePropagator({ propagators: [new _opentelemetry_core.W3CTraceContextPropagator(), new _opentelemetry_core.W3CBaggagePropagator()] }));
		return;
	}
	_opentelemetry_api.propagation.setGlobalPropagator(propagator);
}
function getNonNegativeNumberFromEnv(envVarName) {
	const value = (0, _opentelemetry_core.getNumberFromEnv)(envVarName);
	if (value != null && value <= 0) {
		_opentelemetry_api.diag.warn(`${envVarName} (${value}) is invalid, expected number greater than 0, using default.`);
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
		if (bothSetByUser) _opentelemetry_api.diag.warn(logMessage);
		else _opentelemetry_api.diag.info(logMessage);
		exportTimeoutMillis = exportIntervalMillis;
	}
	return new _opentelemetry_sdk_metrics.PeriodicExportingMetricReader({
		exportTimeoutMillis,
		exportIntervalMillis,
		exporter
	});
}
function getOtlpMetricExporterFromEnv() {
	const protocol = ((0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_METRICS_PROTOCOL") ?? (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
	switch (protocol) {
		case "grpc": return new _opentelemetry_exporter_metrics_otlp_grpc.OTLPMetricExporter();
		case "http/json": return new _opentelemetry_exporter_metrics_otlp_http.OTLPMetricExporter();
		case "http/protobuf": return new _opentelemetry_exporter_metrics_otlp_proto.OTLPMetricExporter();
	}
	_opentelemetry_api.diag.warn(`Unsupported OTLP metrics protocol: "${protocol}". Using http/protobuf.`);
	return new _opentelemetry_exporter_metrics_otlp_proto.OTLPMetricExporter();
}
/**
*
* @returns MetricReader[] if appropriate environment variables are configured
*/
function getMetricReadersFromEnv() {
	const metricReaders = [];
	const enabledExporters = Array.from(new Set((0, _opentelemetry_core.getStringListFromEnv)("OTEL_METRICS_EXPORTER") ?? []));
	if (enabledExporters.length === 0) {
		_opentelemetry_api.diag.debug("OTEL_METRICS_EXPORTER is empty. Using default otlp exporter.");
		enabledExporters.push("otlp");
	}
	if (enabledExporters.includes("none")) {
		_opentelemetry_api.diag.info("OTEL_METRICS_EXPORTER contains \"none\". Metric provider will not be initialized.");
		return metricReaders;
	}
	enabledExporters.forEach((exporter) => {
		if (exporter === "otlp") metricReaders.push(getPeriodicExportingMetricReaderFromEnv(getOtlpMetricExporterFromEnv()));
		else if (exporter === "console") metricReaders.push(new _opentelemetry_sdk_metrics.PeriodicExportingMetricReader({ exporter: new _opentelemetry_sdk_metrics.ConsoleMetricExporter() }));
		else if (exporter === "prometheus") metricReaders.push(new _opentelemetry_exporter_prometheus.PrometheusExporter({
			host: (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_PROMETHEUS_HOST"),
			port: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_EXPORTER_PROMETHEUS_PORT")
		}));
		else _opentelemetry_api.diag.warn(`Unsupported OTEL_METRICS_EXPORTER value: "${exporter}". Supported values are: otlp, console, prometheus, none.`);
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
	return new _opentelemetry_sdk_logs.BatchLogRecordProcessor({
		exporter,
		selfObsMeterProvider,
		...getBatchLogRecordProcessorConfigFromEnv()
	});
}
exports.getBatchLogRecordProcessorConfigFromEnv = getBatchLogRecordProcessorConfigFromEnv;
exports.getBatchLogRecordProcessorFromEnv = getBatchLogRecordProcessorFromEnv;
exports.getLoggerProviderConfigFromEnv = getLoggerProviderConfigFromEnv;
exports.getMetricReadersFromEnv = getMetricReadersFromEnv;
exports.getNonNegativeNumberFromEnv = getNonNegativeNumberFromEnv;
exports.getOtlpMetricExporterFromEnv = getOtlpMetricExporterFromEnv;
exports.getOtlpProtocolFromEnv = getOtlpProtocolFromEnv;
exports.getPeriodicExportingMetricReaderFromEnv = getPeriodicExportingMetricReaderFromEnv;
exports.getPropagatorFromEnv = getPropagatorFromEnv;
exports.getResourceDetectorsFromEnv = getResourceDetectorsFromEnv;
exports.getSpanProcessorsFromEnv = getSpanProcessorsFromEnv;
exports.setupContextManager = setupContextManager;
exports.setupPropagator = setupPropagator;

//# sourceMappingURL=utils.cjs.map