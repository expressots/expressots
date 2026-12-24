let assert = require("assert");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_sdk_trace = require("@opentelemetry/sdk-trace");
let _opentelemetry_exporter_trace_otlp_proto = require("@opentelemetry/exporter-trace-otlp-proto");
let _opentelemetry_exporter_trace_otlp_http = require("@opentelemetry/exporter-trace-otlp-http");
let _opentelemetry_exporter_trace_otlp_grpc = require("@opentelemetry/exporter-trace-otlp-grpc");
let _opentelemetry_propagator_b3 = require("@opentelemetry/propagator-b3");
let _opentelemetry_sdk_logs = require("@opentelemetry/sdk-logs");
let _opentelemetry_exporter_logs_otlp_http = require("@opentelemetry/exporter-logs-otlp-http");
let _opentelemetry_exporter_logs_otlp_grpc = require("@opentelemetry/exporter-logs-otlp-grpc");
let _opentelemetry_exporter_logs_otlp_proto = require("@opentelemetry/exporter-logs-otlp-proto");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_utils = require("./utils.cjs");
// src/create-from-env.ts
/**
* Create SDK components from environment variable settings.
* https://opentelemetry.io/docs/specs/otel/configuration/sdk-environment-variables/
*/
/**
* Return a TextMapPropagator per the OTEL_PROPAGATORS envvar, or a default.
* This *warns* on and ignores unknown propagator names.
* This may return `null` if "none" is in OTEL_PROPAGATORS, or only unknown
* propagator names were provided.
*/
function createPropagatorFromEnv() {
	let propagatorNames = (0, _opentelemetry_core.getStringListFromEnv)("OTEL_PROPAGATORS") ?? [];
	if (propagatorNames.length === 0) propagatorNames = ["tracecontext", "baggage"];
	if (propagatorNames.includes("none")) return null;
	propagatorNames = Array.from(new Set(propagatorNames));
	const propagatorFactory = /* @__PURE__ */ new Map([
		["tracecontext", () => new _opentelemetry_core.W3CTraceContextPropagator()],
		["baggage", () => new _opentelemetry_core.W3CBaggagePropagator()],
		["b3", () => new _opentelemetry_propagator_b3.B3Propagator()],
		["b3multi", () => new _opentelemetry_propagator_b3.B3Propagator({ injectEncoding: _opentelemetry_propagator_b3.B3InjectEncoding.MULTI_HEADER })]
	]);
	const propagators = [];
	for (const name of propagatorNames) {
		const propagator = propagatorFactory.get(name)?.();
		if (!propagator) _opentelemetry_api.diag.warn(`unknown propagator from "OTEL_PROPAGATORS": "${name}"`);
		else propagators.push(propagator);
	}
	if (propagators.length === 0) return null;
	else if (propagators.length === 1) return propagators[0];
	else return new _opentelemetry_core.CompositePropagator({ propagators });
}
function createPropagatorFromOptsAndEnv(opts) {
	let propagator;
	if (opts?.propagators !== void 0) {
		if (!Array.isArray(opts.propagators)) throw new Error("invalid \"propagators\" option: must be an array");
		else if (opts?.propagators.length === 0) propagator = null;
		else if (opts?.propagators.length === 1) propagator = opts?.propagators[0];
		else propagator = new _opentelemetry_core.CompositePropagator({ propagators: opts?.propagators });
	} else propagator = createPropagatorFromEnv();
	return propagator;
}
function createResourceFromOptsAndEnv(opts) {
	let resource = opts?.baseResource ?? (0, _opentelemetry_resources.defaultResource)();
	let detectors;
	if (opts?.resourceDetectors) detectors = opts.resourceDetectors;
	else {
		const DEFAULT_RESOURCE_DETECTOR_NAMES = "service,host,process".split(",");
		let detectorNames = (0, _opentelemetry_core.getStringListFromEnv)("OTEL_NODE_RESOURCE_DETECTORS");
		if (!detectorNames || detectorNames.length === 0) detectorNames = DEFAULT_RESOURCE_DETECTOR_NAMES;
		else if (detectorNames.includes("none")) detectorNames = [];
		else if (detectorNames.includes("all")) detectorNames = "host,process,service".split(",");
		detectors = [];
		for (const detectorName of detectorNames) switch (detectorName) {
			case "process":
				detectors.push(_opentelemetry_resources.processDetector);
				break;
			case "os":
				_opentelemetry_api.diag.warn("\"os\" resource detector name is no longer supported, use \"host\" which populates 'host.*' and 'os.*' resource attributes (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			case "host":
				detectors.push(_opentelemetry_resources.hostDetector);
				detectors.push(_opentelemetry_resources.osDetector);
				break;
			case "serviceinstance":
				_opentelemetry_api.diag.warn("\"serviceinstance\" resource detector name is no longer supported, use \"service\" which populates 'service.instance.id' and reads OTEL_SERVICE_NAME (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			case "service":
				detectors.push(_opentelemetry_resources.serviceInstanceIdDetector);
				detectors.push(_opentelemetry_resources.serviceNameEnvDetector);
				break;
			case "env":
				_opentelemetry_api.diag.warn("\"env\" resource detector name is no longer supported, `OTEL_RESOURCE_ATTRIBUTES` is always read, use \"service\" to handle reading `OTEL_SERVICE_NAME` (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			default: _opentelemetry_api.diag.warn(`unknown resource detector "${detectorName}" in OTEL_NODE_RESOURCE_DETECTORS environment variable: this detector will be skipped`);
		}
	}
	if (detectors.length > 0) resource = resource.merge((0, _opentelemetry_resources.detectResources)({ detectors }));
	let envRes = (0, _opentelemetry_resources.detectResources)({ detectors: [_opentelemetry_resources.resourceAttributesEnvDetector] });
	(0, assert.ok)(envRes?.asyncAttributesPending === false, "this implementation assumes resourceAttributesEnvDetector has no async attributes");
	if (_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME in envRes.attributes && detectors && detectors.includes(_opentelemetry_resources.serviceNameEnvDetector) && (0, _opentelemetry_core.getStringFromEnv)("OTEL_SERVICE_NAME")) {
		const envAttrs = envRes.attributes;
		delete envAttrs[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME];
		envRes = (0, _opentelemetry_resources.resourceFromAttributes)(envAttrs);
	}
	resource = resource.merge(envRes);
	if (opts?.resourceAttributes) resource = resource.merge((0, _opentelemetry_resources.resourceFromAttributes)(opts.resourceAttributes));
	return resource;
}
const DEFAULT_RATIO = 1;
function createSamplerFromEnv() {
	const samplerName = (0, _opentelemetry_core.getStringFromEnv)("OTEL_TRACES_SAMPLER");
	if (samplerName === void 0) return;
	switch (samplerName) {
		case "always_on": return new _opentelemetry_sdk_trace.AlwaysOnSampler();
		case "always_off": return new _opentelemetry_sdk_trace.AlwaysOffSampler();
		case "parentbased_always_on": return new _opentelemetry_sdk_trace.ParentBasedSampler({ root: new _opentelemetry_sdk_trace.AlwaysOnSampler() });
		case "parentbased_always_off": return new _opentelemetry_sdk_trace.ParentBasedSampler({ root: new _opentelemetry_sdk_trace.AlwaysOffSampler() });
		case "traceidratio": return new _opentelemetry_sdk_trace.TraceIdRatioBasedSampler(getSamplerRatioFromEnv());
		case "parentbased_traceidratio": return new _opentelemetry_sdk_trace.ParentBasedSampler({ root: new _opentelemetry_sdk_trace.TraceIdRatioBasedSampler(getSamplerRatioFromEnv()) });
		default:
			_opentelemetry_api.diag.error(`unknown OTEL_TRACES_SAMPLER value "${samplerName}", using default`);
			return;
	}
}
function getSamplerRatioFromEnv() {
	const ratio = (0, _opentelemetry_core.getNumberFromEnv)("OTEL_TRACES_SAMPLER_ARG");
	if (ratio == null) {
		_opentelemetry_api.diag.error(`OTEL_TRACES_SAMPLER_ARG is blank, defaulting to ${DEFAULT_RATIO}.`);
		return DEFAULT_RATIO;
	}
	if (ratio < 0 || ratio > 1) {
		_opentelemetry_api.diag.error(`OTEL_TRACES_SAMPLER_ARG=${ratio} was given, but it is out of range ([0..1]), defaulting to ${DEFAULT_RATIO}.`);
		return DEFAULT_RATIO;
	}
	return ratio;
}
function getNumberFromEnvWithDeprecatedAlias(name, deprecatedName) {
	if ((0, _opentelemetry_core.getStringFromEnv)(deprecatedName) !== void 0) _opentelemetry_api.diag.warn(`${deprecatedName} is deprecated. Use ${name} instead. Support for ${deprecatedName} will be removed in a future release.`);
	return (0, _opentelemetry_core.getNumberFromEnv)(name) ?? (0, _opentelemetry_core.getNumberFromEnv)(deprecatedName);
}
function createSpanLimitsFromEnv() {
	return {
		attributeCountLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT") ?? (0, _opentelemetry_core.getNumberFromEnv)("OTEL_ATTRIBUTE_COUNT_LIMIT"),
		attributeValueLengthLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT") ?? (0, _opentelemetry_core.getNumberFromEnv)("OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT"),
		eventCountLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_SPAN_EVENT_COUNT_LIMIT"),
		linkCountLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_SPAN_LINK_COUNT_LIMIT"),
		attributePerEventCountLimit: getNumberFromEnvWithDeprecatedAlias("OTEL_EVENT_ATTRIBUTE_COUNT_LIMIT", "OTEL_SPAN_ATTRIBUTE_PER_EVENT_COUNT_LIMIT"),
		attributePerLinkCountLimit: getNumberFromEnvWithDeprecatedAlias("OTEL_LINK_ATTRIBUTE_COUNT_LIMIT", "OTEL_SPAN_ATTRIBUTE_PER_LINK_COUNT_LIMIT")
	};
}
function createBatchSpanProcessorFromEnv(exporter, selfObsMeterProvider) {
	return new _opentelemetry_sdk_trace.BatchSpanProcessor({
		exporter,
		selfObsMeterProvider,
		maxQueueSize: require_utils.getNonNegativeNumberFromEnv("OTEL_BSP_MAX_QUEUE_SIZE"),
		scheduledDelayMillis: require_utils.getNonNegativeNumberFromEnv("OTEL_BSP_SCHEDULE_DELAY"),
		exportTimeoutMillis: require_utils.getNonNegativeNumberFromEnv("OTEL_BSP_EXPORT_TIMEOUT"),
		maxExportBatchSize: require_utils.getNonNegativeNumberFromEnv("OTEL_BSP_MAX_EXPORT_BATCH_SIZE")
	});
}
function createSpanProcessorsFromEnv(selfObsMeterProvider) {
	let exporterNames = Array.from(new Set((0, _opentelemetry_core.getStringListFromEnv)("OTEL_TRACES_EXPORTER") ?? []));
	if (exporterNames.length === 0) exporterNames = ["otlp"];
	if (exporterNames.includes("none")) return [];
	const exporters = [];
	for (const exporterName of exporterNames) switch (exporterName) {
		case "otlp": {
			const protocol = ((0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_TRACES_PROTOCOL") ?? (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
			switch (protocol) {
				case "grpc":
					exporters.push(new _opentelemetry_exporter_trace_otlp_grpc.OTLPTraceExporter());
					break;
				case "http/json":
					exporters.push(new _opentelemetry_exporter_trace_otlp_http.OTLPTraceExporter());
					break;
				case "http/protobuf":
					exporters.push(new _opentelemetry_exporter_trace_otlp_proto.OTLPTraceExporter());
					break;
				default:
					_opentelemetry_api.diag.warn(`Unsupported OTLP traces protocol: "${protocol}". Using http/protobuf.`);
					exporters.push(new _opentelemetry_exporter_trace_otlp_proto.OTLPTraceExporter());
			}
			break;
		}
		case "console":
			exporters.push(new _opentelemetry_sdk_trace.ConsoleSpanExporter());
			break;
		default: _opentelemetry_api.diag.warn(`Unsupported exporter name in OTEL_TRACES_EXPORTER: "${exporterName}". Supported values are: otlp, console, none.`);
	}
	return exporters.map((exporter) => {
		if (exporter instanceof _opentelemetry_sdk_trace.ConsoleSpanExporter) return new _opentelemetry_sdk_trace.SimpleSpanProcessor({
			exporter,
			selfObsMeterProvider
		});
		else return createBatchSpanProcessorFromEnv(exporter, selfObsMeterProvider);
	});
}
function createTracerProviderFromOptsAndEnv(resource, opts, meterProvider) {
	let spanProcessors;
	if (opts?.spanProcessors) spanProcessors = opts.spanProcessors;
	else spanProcessors = createSpanProcessorsFromEnv(meterProvider);
	if (spanProcessors.length === 0) return;
	else return new _opentelemetry_sdk_trace.TracerProvider({
		resource,
		spanProcessors,
		sampler: opts?.sampler ?? createSamplerFromEnv(),
		spanLimits: {
			...createSpanLimitsFromEnv(),
			...opts?.spanLimits
		},
		idGenerator: opts?.idGenerator,
		meterProvider
	});
}
function createLogRecordLimitsFromEnv() {
	return {
		attributeCountLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_LOGRECORD_ATTRIBUTE_COUNT_LIMIT") ?? (0, _opentelemetry_core.getNumberFromEnv)("OTEL_ATTRIBUTE_COUNT_LIMIT"),
		attributeValueLengthLimit: (0, _opentelemetry_core.getNumberFromEnv)("OTEL_LOGRECORD_ATTRIBUTE_VALUE_LENGTH_LIMIT") ?? (0, _opentelemetry_core.getNumberFromEnv)("OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT")
	};
}
function createLogRecordProcessorsFromEnv(selfObsMeterProvider) {
	let exporterNames = Array.from(new Set((0, _opentelemetry_core.getStringListFromEnv)("OTEL_LOGS_EXPORTER") ?? []));
	if (exporterNames.length === 0) exporterNames = ["otlp"];
	if (exporterNames.includes("none")) return [];
	const exporters = [];
	for (const exporterName of exporterNames) switch (exporterName) {
		case "otlp": {
			const protocol = ((0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_LOGS_PROTOCOL") ?? (0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
			switch (protocol) {
				case "grpc":
					exporters.push(new _opentelemetry_exporter_logs_otlp_grpc.OTLPLogExporter());
					break;
				case "http/json":
					exporters.push(new _opentelemetry_exporter_logs_otlp_http.OTLPLogExporter());
					break;
				case "http/protobuf":
					exporters.push(new _opentelemetry_exporter_logs_otlp_proto.OTLPLogExporter());
					break;
				default:
					_opentelemetry_api.diag.warn(`Unsupported OTLP logs protocol: "${protocol}". Using http/protobuf.`);
					exporters.push(new _opentelemetry_exporter_logs_otlp_proto.OTLPLogExporter());
			}
			break;
		}
		case "console":
			exporters.push(new _opentelemetry_sdk_logs.ConsoleLogRecordExporter());
			break;
		default: _opentelemetry_api.diag.warn(`Unsupported exporter name in OTEL_LOGS_EXPORTER: "${exporterName}". Supported values are: otlp, console, none.`);
	}
	return exporters.map((exporter) => {
		if (exporter instanceof _opentelemetry_sdk_logs.ConsoleLogRecordExporter) return new _opentelemetry_sdk_logs.SimpleLogRecordProcessor({
			exporter,
			selfObsMeterProvider
		});
		else return require_utils.getBatchLogRecordProcessorFromEnv(exporter, selfObsMeterProvider);
	});
}
function createLoggerProviderFromOptsAndEnv(resource, opts, meterProvider) {
	let processors;
	if (opts?.logRecordProcessors) processors = opts.logRecordProcessors;
	else processors = createLogRecordProcessorsFromEnv(meterProvider);
	if (processors.length === 0) return;
	else return new _opentelemetry_sdk_logs.LoggerProvider({
		resource,
		processors,
		logRecordLimits: {
			...createLogRecordLimitsFromEnv(),
			...opts?.logRecordLimits
		},
		meterProvider
	});
}
function createMeterProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled) {
	let readers;
	if (opts?.metricReaders) readers = opts.metricReaders;
	else readers = require_utils.getMetricReadersFromEnv();
	if (readers.length === 0) return;
	else return new _opentelemetry_sdk_metrics.MeterProvider({
		resource,
		views: opts?.views,
		readers,
		sdkMetricsEnabled
	});
}
exports.createBatchSpanProcessorFromEnv = createBatchSpanProcessorFromEnv;
exports.createLoggerProviderFromOptsAndEnv = createLoggerProviderFromOptsAndEnv;
exports.createMeterProviderFromOptsAndEnv = createMeterProviderFromOptsAndEnv;
exports.createPropagatorFromOptsAndEnv = createPropagatorFromOptsAndEnv;
exports.createResourceFromOptsAndEnv = createResourceFromOptsAndEnv;
exports.createSamplerFromEnv = createSamplerFromEnv;
exports.createSpanLimitsFromEnv = createSpanLimitsFromEnv;
exports.createTracerProviderFromOptsAndEnv = createTracerProviderFromOptsAndEnv;

//# sourceMappingURL=create-from-env.cjs.map