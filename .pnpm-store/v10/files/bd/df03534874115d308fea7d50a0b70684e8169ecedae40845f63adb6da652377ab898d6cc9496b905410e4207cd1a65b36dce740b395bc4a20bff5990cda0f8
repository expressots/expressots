import { ok } from "assert";
import { diag } from "@opentelemetry/api";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator, getNumberFromEnv, getStringFromEnv, getStringListFromEnv } from "@opentelemetry/core";
import { AlwaysOffSampler, AlwaysOnSampler, BatchSpanProcessor, ConsoleSpanExporter, ParentBasedSampler, SimpleSpanProcessor, TraceIdRatioBasedSampler, TracerProvider } from "@opentelemetry/sdk-trace";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { OTLPTraceExporter as OTLPTraceExporter$1 } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPTraceExporter as OTLPTraceExporter$2 } from "@opentelemetry/exporter-trace-otlp-grpc";
import { B3InjectEncoding, B3Propagator } from "@opentelemetry/propagator-b3";
import { ConsoleLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPLogExporter as OTLPLogExporter$1 } from "@opentelemetry/exporter-logs-otlp-grpc";
import { OTLPLogExporter as OTLPLogExporter$2 } from "@opentelemetry/exporter-logs-otlp-proto";
import { MeterProvider } from "@opentelemetry/sdk-metrics";
import { defaultResource, detectResources, hostDetector, osDetector, processDetector, resourceAttributesEnvDetector, resourceFromAttributes, serviceInstanceIdDetector, serviceNameEnvDetector } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import { getBatchLogRecordProcessorFromEnv, getMetricReadersFromEnv, getNonNegativeNumberFromEnv } from "./utils.mjs";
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
	let propagatorNames = getStringListFromEnv("OTEL_PROPAGATORS") ?? [];
	if (propagatorNames.length === 0) propagatorNames = ["tracecontext", "baggage"];
	if (propagatorNames.includes("none")) return null;
	propagatorNames = Array.from(new Set(propagatorNames));
	const propagatorFactory = /* @__PURE__ */ new Map([
		["tracecontext", () => new W3CTraceContextPropagator()],
		["baggage", () => new W3CBaggagePropagator()],
		["b3", () => new B3Propagator()],
		["b3multi", () => new B3Propagator({ injectEncoding: B3InjectEncoding.MULTI_HEADER })]
	]);
	const propagators = [];
	for (const name of propagatorNames) {
		const propagator = propagatorFactory.get(name)?.();
		if (!propagator) diag.warn(`unknown propagator from "OTEL_PROPAGATORS": "${name}"`);
		else propagators.push(propagator);
	}
	if (propagators.length === 0) return null;
	else if (propagators.length === 1) return propagators[0];
	else return new CompositePropagator({ propagators });
}
function createPropagatorFromOptsAndEnv(opts) {
	let propagator;
	if (opts?.propagators !== void 0) {
		if (!Array.isArray(opts.propagators)) throw new Error("invalid \"propagators\" option: must be an array");
		else if (opts?.propagators.length === 0) propagator = null;
		else if (opts?.propagators.length === 1) propagator = opts?.propagators[0];
		else propagator = new CompositePropagator({ propagators: opts?.propagators });
	} else propagator = createPropagatorFromEnv();
	return propagator;
}
function createResourceFromOptsAndEnv(opts) {
	let resource = opts?.baseResource ?? defaultResource();
	let detectors;
	if (opts?.resourceDetectors) detectors = opts.resourceDetectors;
	else {
		const DEFAULT_RESOURCE_DETECTOR_NAMES = "service,host,process".split(",");
		let detectorNames = getStringListFromEnv("OTEL_NODE_RESOURCE_DETECTORS");
		if (!detectorNames || detectorNames.length === 0) detectorNames = DEFAULT_RESOURCE_DETECTOR_NAMES;
		else if (detectorNames.includes("none")) detectorNames = [];
		else if (detectorNames.includes("all")) detectorNames = "host,process,service".split(",");
		detectors = [];
		for (const detectorName of detectorNames) switch (detectorName) {
			case "process":
				detectors.push(processDetector);
				break;
			case "os":
				diag.warn("\"os\" resource detector name is no longer supported, use \"host\" which populates 'host.*' and 'os.*' resource attributes (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			case "host":
				detectors.push(hostDetector);
				detectors.push(osDetector);
				break;
			case "serviceinstance":
				diag.warn("\"serviceinstance\" resource detector name is no longer supported, use \"service\" which populates 'service.instance.id' and reads OTEL_SERVICE_NAME (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			case "service":
				detectors.push(serviceInstanceIdDetector);
				detectors.push(serviceNameEnvDetector);
				break;
			case "env":
				diag.warn("\"env\" resource detector name is no longer supported, `OTEL_RESOURCE_ATTRIBUTES` is always read, use \"service\" to handle reading `OTEL_SERVICE_NAME` (see https://opentelemetry.io/docs/specs/otel/resource/sdk/#resource-detector-name)");
				break;
			default: diag.warn(`unknown resource detector "${detectorName}" in OTEL_NODE_RESOURCE_DETECTORS environment variable: this detector will be skipped`);
		}
	}
	if (detectors.length > 0) resource = resource.merge(detectResources({ detectors }));
	let envRes = detectResources({ detectors: [resourceAttributesEnvDetector] });
	ok(envRes?.asyncAttributesPending === false, "this implementation assumes resourceAttributesEnvDetector has no async attributes");
	if (ATTR_SERVICE_NAME in envRes.attributes && detectors && detectors.includes(serviceNameEnvDetector) && getStringFromEnv("OTEL_SERVICE_NAME")) {
		const envAttrs = envRes.attributes;
		delete envAttrs[ATTR_SERVICE_NAME];
		envRes = resourceFromAttributes(envAttrs);
	}
	resource = resource.merge(envRes);
	if (opts?.resourceAttributes) resource = resource.merge(resourceFromAttributes(opts.resourceAttributes));
	return resource;
}
const DEFAULT_RATIO = 1;
function createSamplerFromEnv() {
	const samplerName = getStringFromEnv("OTEL_TRACES_SAMPLER");
	if (samplerName === void 0) return;
	switch (samplerName) {
		case "always_on": return new AlwaysOnSampler();
		case "always_off": return new AlwaysOffSampler();
		case "parentbased_always_on": return new ParentBasedSampler({ root: new AlwaysOnSampler() });
		case "parentbased_always_off": return new ParentBasedSampler({ root: new AlwaysOffSampler() });
		case "traceidratio": return new TraceIdRatioBasedSampler(getSamplerRatioFromEnv());
		case "parentbased_traceidratio": return new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(getSamplerRatioFromEnv()) });
		default:
			diag.error(`unknown OTEL_TRACES_SAMPLER value "${samplerName}", using default`);
			return;
	}
}
function getSamplerRatioFromEnv() {
	const ratio = getNumberFromEnv("OTEL_TRACES_SAMPLER_ARG");
	if (ratio == null) {
		diag.error(`OTEL_TRACES_SAMPLER_ARG is blank, defaulting to ${DEFAULT_RATIO}.`);
		return DEFAULT_RATIO;
	}
	if (ratio < 0 || ratio > 1) {
		diag.error(`OTEL_TRACES_SAMPLER_ARG=${ratio} was given, but it is out of range ([0..1]), defaulting to ${DEFAULT_RATIO}.`);
		return DEFAULT_RATIO;
	}
	return ratio;
}
function getNumberFromEnvWithDeprecatedAlias(name, deprecatedName) {
	if (getStringFromEnv(deprecatedName) !== void 0) diag.warn(`${deprecatedName} is deprecated. Use ${name} instead. Support for ${deprecatedName} will be removed in a future release.`);
	return getNumberFromEnv(name) ?? getNumberFromEnv(deprecatedName);
}
function createSpanLimitsFromEnv() {
	return {
		attributeCountLimit: getNumberFromEnv("OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT") ?? getNumberFromEnv("OTEL_ATTRIBUTE_COUNT_LIMIT"),
		attributeValueLengthLimit: getNumberFromEnv("OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT") ?? getNumberFromEnv("OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT"),
		eventCountLimit: getNumberFromEnv("OTEL_SPAN_EVENT_COUNT_LIMIT"),
		linkCountLimit: getNumberFromEnv("OTEL_SPAN_LINK_COUNT_LIMIT"),
		attributePerEventCountLimit: getNumberFromEnvWithDeprecatedAlias("OTEL_EVENT_ATTRIBUTE_COUNT_LIMIT", "OTEL_SPAN_ATTRIBUTE_PER_EVENT_COUNT_LIMIT"),
		attributePerLinkCountLimit: getNumberFromEnvWithDeprecatedAlias("OTEL_LINK_ATTRIBUTE_COUNT_LIMIT", "OTEL_SPAN_ATTRIBUTE_PER_LINK_COUNT_LIMIT")
	};
}
function createBatchSpanProcessorFromEnv(exporter, selfObsMeterProvider) {
	return new BatchSpanProcessor({
		exporter,
		selfObsMeterProvider,
		maxQueueSize: getNonNegativeNumberFromEnv("OTEL_BSP_MAX_QUEUE_SIZE"),
		scheduledDelayMillis: getNonNegativeNumberFromEnv("OTEL_BSP_SCHEDULE_DELAY"),
		exportTimeoutMillis: getNonNegativeNumberFromEnv("OTEL_BSP_EXPORT_TIMEOUT"),
		maxExportBatchSize: getNonNegativeNumberFromEnv("OTEL_BSP_MAX_EXPORT_BATCH_SIZE")
	});
}
function createSpanProcessorsFromEnv(selfObsMeterProvider) {
	let exporterNames = Array.from(new Set(getStringListFromEnv("OTEL_TRACES_EXPORTER") ?? []));
	if (exporterNames.length === 0) exporterNames = ["otlp"];
	if (exporterNames.includes("none")) return [];
	const exporters = [];
	for (const exporterName of exporterNames) switch (exporterName) {
		case "otlp": {
			const protocol = (getStringFromEnv("OTEL_EXPORTER_OTLP_TRACES_PROTOCOL") ?? getStringFromEnv("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
			switch (protocol) {
				case "grpc":
					exporters.push(new OTLPTraceExporter$2());
					break;
				case "http/json":
					exporters.push(new OTLPTraceExporter$1());
					break;
				case "http/protobuf":
					exporters.push(new OTLPTraceExporter());
					break;
				default:
					diag.warn(`Unsupported OTLP traces protocol: "${protocol}". Using http/protobuf.`);
					exporters.push(new OTLPTraceExporter());
			}
			break;
		}
		case "console":
			exporters.push(new ConsoleSpanExporter());
			break;
		default: diag.warn(`Unsupported exporter name in OTEL_TRACES_EXPORTER: "${exporterName}". Supported values are: otlp, console, none.`);
	}
	return exporters.map((exporter) => {
		if (exporter instanceof ConsoleSpanExporter) return new SimpleSpanProcessor({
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
	else return new TracerProvider({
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
		attributeCountLimit: getNumberFromEnv("OTEL_LOGRECORD_ATTRIBUTE_COUNT_LIMIT") ?? getNumberFromEnv("OTEL_ATTRIBUTE_COUNT_LIMIT"),
		attributeValueLengthLimit: getNumberFromEnv("OTEL_LOGRECORD_ATTRIBUTE_VALUE_LENGTH_LIMIT") ?? getNumberFromEnv("OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT")
	};
}
function createLogRecordProcessorsFromEnv(selfObsMeterProvider) {
	let exporterNames = Array.from(new Set(getStringListFromEnv("OTEL_LOGS_EXPORTER") ?? []));
	if (exporterNames.length === 0) exporterNames = ["otlp"];
	if (exporterNames.includes("none")) return [];
	const exporters = [];
	for (const exporterName of exporterNames) switch (exporterName) {
		case "otlp": {
			const protocol = (getStringFromEnv("OTEL_EXPORTER_OTLP_LOGS_PROTOCOL") ?? getStringFromEnv("OTEL_EXPORTER_OTLP_PROTOCOL"))?.trim() || "http/protobuf";
			switch (protocol) {
				case "grpc":
					exporters.push(new OTLPLogExporter$1());
					break;
				case "http/json":
					exporters.push(new OTLPLogExporter());
					break;
				case "http/protobuf":
					exporters.push(new OTLPLogExporter$2());
					break;
				default:
					diag.warn(`Unsupported OTLP logs protocol: "${protocol}". Using http/protobuf.`);
					exporters.push(new OTLPLogExporter$2());
			}
			break;
		}
		case "console":
			exporters.push(new ConsoleLogRecordExporter());
			break;
		default: diag.warn(`Unsupported exporter name in OTEL_LOGS_EXPORTER: "${exporterName}". Supported values are: otlp, console, none.`);
	}
	return exporters.map((exporter) => {
		if (exporter instanceof ConsoleLogRecordExporter) return new SimpleLogRecordProcessor({
			exporter,
			selfObsMeterProvider
		});
		else return getBatchLogRecordProcessorFromEnv(exporter, selfObsMeterProvider);
	});
}
function createLoggerProviderFromOptsAndEnv(resource, opts, meterProvider) {
	let processors;
	if (opts?.logRecordProcessors) processors = opts.logRecordProcessors;
	else processors = createLogRecordProcessorsFromEnv(meterProvider);
	if (processors.length === 0) return;
	else return new LoggerProvider({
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
	else readers = getMetricReadersFromEnv();
	if (readers.length === 0) return;
	else return new MeterProvider({
		resource,
		views: opts?.views,
		readers,
		sdkMetricsEnabled
	});
}
export { createBatchSpanProcessorFromEnv, createLoggerProviderFromOptsAndEnv, createMeterProviderFromOptsAndEnv, createPropagatorFromOptsAndEnv, createResourceFromOptsAndEnv, createSamplerFromEnv, createSpanLimitsFromEnv, createTracerProviderFromOptsAndEnv };

//# sourceMappingURL=create-from-env.mjs.map