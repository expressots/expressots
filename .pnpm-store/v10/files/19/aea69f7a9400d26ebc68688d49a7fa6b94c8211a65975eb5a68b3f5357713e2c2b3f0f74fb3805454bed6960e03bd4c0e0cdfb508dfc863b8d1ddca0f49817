const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
let util = require("util");
let fs = require("fs");
let path = require("path");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_sdk_trace = require("@opentelemetry/sdk-trace");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_exporter_logs_otlp_http = require("@opentelemetry/exporter-logs-otlp-http");
let _opentelemetry_exporter_logs_otlp_grpc = require("@opentelemetry/exporter-logs-otlp-grpc");
let _opentelemetry_exporter_logs_otlp_proto = require("@opentelemetry/exporter-logs-otlp-proto");
let _opentelemetry_exporter_metrics_otlp_grpc = require("@opentelemetry/exporter-metrics-otlp-grpc");
let _opentelemetry_exporter_metrics_otlp_http = require("@opentelemetry/exporter-metrics-otlp-http");
let _opentelemetry_exporter_metrics_otlp_proto = require("@opentelemetry/exporter-metrics-otlp-proto");
let _opentelemetry_exporter_trace_otlp_proto = require("@opentelemetry/exporter-trace-otlp-proto");
let _opentelemetry_exporter_trace_otlp_http = require("@opentelemetry/exporter-trace-otlp-http");
let _opentelemetry_exporter_trace_otlp_grpc = require("@opentelemetry/exporter-trace-otlp-grpc");
let _opentelemetry_otlp_exporter_base = require("@opentelemetry/otlp-exporter-base");
let _opentelemetry_otlp_grpc_exporter_base = require("@opentelemetry/otlp-grpc-exporter-base");
let _opentelemetry_sdk_config = require("@opentelemetry/sdk-config");
let _opentelemetry_sdk_logs = require("@opentelemetry/sdk-logs");
let _opentelemetry_propagator_b3 = require("@opentelemetry/propagator-b3");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
let _opentelemetry_exporter_prometheus = require("@opentelemetry/exporter-prometheus");
path = require_runtime.__toESM(path);
// src/create-from-config.ts
/**
* Create SDK components from parsed declarative config.
* https://opentelemetry.io/docs/specs/otel/configuration/sdk/#create
*
* Dev Notes:
* This file exports `create<SDK Thing>FromConfig(...)` functions intended to
* be used by the "create" step of `startNodeSDK()`.
*/
function getGrpcMetadataFromHeaders(headers, headersList) {
	const headerValues = (0, _opentelemetry_sdk_config.mergeHeadersConfig)(headers, headersList);
	if (!headerValues || Object.keys(headerValues).length === 0) return;
	const metadata = (0, _opentelemetry_otlp_grpc_exporter_base.createEmptyMetadata)();
	for (const [name, value] of Object.entries(headerValues)) metadata.set(name, value);
	return metadata;
}
/**
* Warn if some props from a declarative config object have not been handled.
*
* This is intended to be used by `create*FromConfig()` functions. It is a low
* tech mechanism to add awareness when a given valid config is not being
* completely handled. This could help when properties are added to the
* configuration schema. (A higher tech mechanism that wraps the parsed
* configuration during `create()` and watches for untouched properties
* might be nice.)
*/
function checkConfigUse(name, props, handledProps) {
	if (!props) return;
	const unhandledProps = Object.keys(props).filter((k) => !handledProps.includes(k));
	if (unhandledProps.length > 0) _opentelemetry_api.diag.warn(`Config warning: some specified ${name} configuration properties were not handled by SDK setup: ${JSON.stringify(unhandledProps)}`);
}
const EMPTY_CONFIG_PROPERTIES = Object.freeze({});
/**
* Return the single non-undefined entry in the given config object, or throw.
* As well, if the entry value is `null`, then return an empty ConfigProperties.
*
* It is common for Declarative Configuration to have config objects with
* a single entry, e.g.
*
*    "SpanExporter": {
*      "type": "object",
*      "additionalProperties": {
*        "type": [
*          "object",
*          "null"
*        ]
*      },
*      "minProperties": 1,
*      "maxProperties": 1,
*
* - The JSON schema `"null"` allows YAML like this:
*      exporter:
*        console:
*   where the parsed config object is `exporter: { console: null }`.
*   As a convenience for ComponentProvider functions that accept a
*   `ConfigProperties`, an empty ConfigProperties is returned in place of
*   `null`.
* - The TypeScript types cannot express the minProperties/maxProperties from
*   the JSON schema. We guard against that here.
*/
function mustSingleEntry(configObj, configTypeName) {
	const entries = Object.entries(configObj).filter(([_name, properties]) => properties !== void 0);
	if (entries.length !== 1) {
		const entryNames = entries.map((e) => e[0]);
		throw new Error(`invalid ${configTypeName} in configuration: must have exactly one entry: entries=${JSON.stringify(entryNames)}`);
	}
	return [entries[0][0], entries[0][1] ?? EMPTY_CONFIG_PROPERTIES];
}
function loadTlsConfigFile(absPath, propName) {
	try {
		if (!path.isAbsolute(absPath)) throw new Error(`TLS config file "${absPath}" must be an absolute path`);
		return (0, fs.readFileSync)(absPath);
	} catch (err) {
		throw new Error(`could not load "tls.${propName}" from config: ${err.message}`, { cause: err });
	}
}
/**
* Get TLS-related HTTP client options from declarative configuration.
* https://opentelemetry.io/docs/specs/otel-config/types/#type-httptls
* https://nodejs.org/api/tls.html#tlscreatesecurecontextoptions
*/
function httpTlsOptionsFromConfig(tls) {
	if (!tls) return;
	checkConfigUse("HttpTls", tls, [
		"ca_file",
		"cert_file",
		"key_file"
	]);
	const httpTlsOptions = {};
	if (tls.ca_file) httpTlsOptions.ca = loadTlsConfigFile(tls.ca_file, "ca_file");
	if (tls.cert_file) httpTlsOptions.cert = loadTlsConfigFile(tls.cert_file, "cert_file");
	if (tls.key_file) httpTlsOptions.key = loadTlsConfigFile(tls.key_file, "key_file");
	return httpTlsOptions;
}
function grpcCredentialsFromConfig(tls, endpoint) {
	if (!tls) return;
	checkConfigUse("GrpcTls", tls, [
		"insecure",
		"ca_file",
		"cert_file",
		"key_file"
	]);
	const httpsEndpoint = /^https:\/\//i.test(endpoint?.trim() ?? "");
	if (tls.insecure && !httpsEndpoint) return (0, _opentelemetry_otlp_grpc_exporter_base.createInsecureCredentials)();
	if (tls.insecure && httpsEndpoint) _opentelemetry_api.diag.warn("Config: tls.insecure is ignored because the endpoint uses the https scheme; TLS will be used");
	const rootCert = tls.ca_file ? loadTlsConfigFile(tls.ca_file, "ca_file") : void 0;
	const privateKey = tls.key_file ? loadTlsConfigFile(tls.key_file, "key_file") : void 0;
	const certChain = tls.cert_file ? loadTlsConfigFile(tls.cert_file, "cert_file") : void 0;
	if (rootCert || privateKey || certChain || tls.insecure) return (0, _opentelemetry_otlp_grpc_exporter_base.createSslCredentials)(rootCert, privateKey, certChain);
}
/**
* Validate an export(er) timeout value.
* "timeout" properties in the declarative config schema are typically
* described with:
*
* 1. Value must be non-negative.
* 2. A value of 0 indicates no limit (infinity).
*
* Search "timeout" at https://opentelemetry.io/docs/specs/otel-config/types/
*
* This function enforces (1), and guards against (2) because current OTel
* JS SDK components do *not* handle a `0` timeout value.
* See https://github.com/open-telemetry/opentelemetry-js/issues/6617
*/
function validateExportTimeoutConfig(timeout, errLabel) {
	if (timeout == null) return;
	else if (timeout < 0) throw new Error(`${errLabel} value must be non-negative: ${timeout}`);
	else if (timeout === 0) throw new Error(`${errLabel} of 0 (infinite) is not supported`);
	return timeout;
}
function createPropagatorFromConfig(reg, propagatorConfig) {
	const configComposite = (0, _opentelemetry_sdk_config.mergePropagatorCompositeConfig)(propagatorConfig.composite, propagatorConfig.composite_list);
	if (!configComposite) return;
	const kvFromItem = (item) => {
		const keys = [];
		let value = void 0;
		for (const key of Object.keys(item)) {
			value = item[key];
			if (value === void 0) continue;
			const v = item[key];
			if (v === void 0) continue;
			keys.push(key);
			value = v;
		}
		if (keys.length !== 1) throw new Error(`invalid "propagator" entry in configuration, there must be exactly one key (with a non-undefined value): ${(0, util.inspect)(item)}`);
		return [keys[0], value];
	};
	const names = /* @__PURE__ */ new Set();
	const kvs = [];
	for (const item of configComposite) {
		const kv = kvFromItem(item);
		const k = kv[0];
		if (names.has(k)) continue;
		names.add(k);
		kvs.push(kv);
		if (k === "none") return;
	}
	const propagators = [];
	for (const [name, value] of kvs) {
		const provider = reg["TextMapPropagator"]?.[name];
		if (!provider) throw new Error(`unknown TextMapPropagator name in configuration: "${name}"`);
		const propagator = provider(reg, value ?? EMPTY_CONFIG_PROPERTIES);
		propagators.push(propagator);
	}
	if (propagators.length === 0) return;
	else return new _opentelemetry_core.CompositePropagator({ propagators });
}
/**
* Combines multiple resource detectors into a single one.
*
* An `ExperimentalResourceDetector` component provider returns a *single*
* `ResourceDetector`. However, some declarative config resource detector
* names are implemented with *multiple* separate ResourceDetectors.
* E.g. "host" is a combo of `hostDetector` and `osDetector`.
*
* Limitation: Behavior is undefined if the multiple detectors return
* conflicting attributes.
*/
var CompositeResourceDetector = class {
	_detectors;
	constructor(detectors) {
		this._detectors = detectors;
	}
	detect() {
		const attrsArr = this._detectors.map((d) => d.detect().attributes);
		return { attributes: Object.assign({}, ...attrsArr) };
	}
};
function createResourceFromConfig(reg, resourceConfig) {
	checkConfigUse("Resource", resourceConfig, [
		"attributes",
		"attributes_list",
		"schema_url",
		"detection/development"
	]);
	let resource = (0, _opentelemetry_resources.defaultResource)();
	if (!resourceConfig) return resource;
	if (resourceConfig["detection/development"]) {
		checkConfigUse("ExperimentalResourceDetection", resourceConfig["detection/development"], ["detectors"]);
		if (resourceConfig["detection/development"].detectors) {
			const detectors = [];
			for (const d of resourceConfig["detection/development"].detectors) {
				const [name, properties] = mustSingleEntry(d, "ExperimentalResourceDetector");
				const provider = reg["ExperimentalResourceDetector"]?.[name];
				if (provider) {
					const detector = provider(reg, properties);
					detectors.push(detector);
				} else _opentelemetry_api.diag.warn(`unknown ExperimentalResourceDetector name in configuration: "${name}" (skipping)`);
			}
			if (detectors.length > 0) resource = resource.merge((0, _opentelemetry_resources.detectResources)({ detectors }));
		}
	}
	const configAttrs = (0, _opentelemetry_sdk_config.mergeResourceAttributesConfig)(resourceConfig.attributes, resourceConfig.attributes_list);
	if (configAttrs && configAttrs.length > 0) {
		const attrs = {};
		for (const a of configAttrs) if (a.value !== null) attrs[a.name] = a.value;
		resource = resource.merge((0, _opentelemetry_resources.resourceFromAttributes)(attrs));
	}
	if (resourceConfig.schema_url) resource = resource.merge((0, _opentelemetry_resources.resourceFromAttributes)({}, { schemaUrl: resourceConfig.schema_url }));
	return resource;
}
function createLogRecordLimitsFromConfig(limits, attribute_limits) {
	if (!limits && !attribute_limits) return;
	return {
		attributeValueLengthLimit: limits?.attribute_value_length_limit ?? attribute_limits?.attribute_value_length_limit ?? void 0,
		attributeCountLimit: limits?.attribute_count_limit ?? attribute_limits?.attribute_count_limit ?? void 0
	};
}
function createConsoleLogRecordExporterFromConfig(_reg, properties) {
	checkConfigUse("ConsoleLogRecordExporter", properties, []);
	return new _opentelemetry_sdk_logs.ConsoleLogRecordExporter();
}
function createHttpLogRecordExporterFromConfig(_reg, properties) {
	checkConfigUse("OtlpHttpExporter", properties, [
		"compression",
		"endpoint",
		"headers",
		"headers_list",
		"timeout",
		"tls",
		"encoding"
	]);
	const props = properties;
	const commonOpts = {
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? void 0,
		headers: (0, _opentelemetry_sdk_config.mergeHeadersConfig)(props?.headers, props?.headers_list),
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "OtlpHttpExporter.timeout"),
		httpAgentOptions: httpTlsOptionsFromConfig(props?.tls)
	};
	const encoding = props?.encoding ?? "protobuf";
	switch (encoding) {
		case "json": return new _opentelemetry_exporter_logs_otlp_http.OTLPLogExporter(commonOpts);
		case "protobuf": return new _opentelemetry_exporter_logs_otlp_proto.OTLPLogExporter(commonOpts);
		default: throw new Error(`unknown OtlpHttpExporter encoding in configuration: "${encoding}"`);
	}
}
function createOtlpGrpcLogRecordExporterFromConfig(_reg, properties) {
	checkConfigUse("OtlpGrpcExporter", properties, [
		"compression",
		"endpoint",
		"timeout",
		"tls",
		"headers",
		"headers_list"
	]);
	const props = properties;
	return new _opentelemetry_exporter_logs_otlp_grpc.OTLPLogExporter({
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? "http://localhost:4317",
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "OtlpGrpcExporter.timeout"),
		credentials: grpcCredentialsFromConfig(props?.tls, props?.endpoint),
		metadata: getGrpcMetadataFromHeaders(props?.headers, props?.headers_list)
	});
}
function createLogRecordExporterFromConfig(reg, exporter) {
	const [name, properties] = mustSingleEntry(exporter, "LogRecordExporter");
	const provider = reg["LogRecordExporter"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown LogRecordExporter name in configuration: "${name}"`);
}
function createBatchLogRecordProcessorFromConfig(reg, properties) {
	checkConfigUse("BatchLogRecordProcessor", properties, [
		"exporter",
		"max_queue_size",
		"max_export_batch_size",
		"schedule_delay",
		"export_timeout"
	]);
	const props = properties;
	const exporter = createLogRecordExporterFromConfig(reg, props.exporter);
	return new _opentelemetry_sdk_logs.BatchLogRecordProcessor({
		exporter,
		maxQueueSize: props.max_queue_size ?? void 0,
		maxExportBatchSize: props.max_export_batch_size ?? void 0,
		scheduledDelayMillis: props.schedule_delay ?? void 0,
		exportTimeoutMillis: validateExportTimeoutConfig(props.export_timeout, "BatchLogRecordProcessor.export_timeout")
	});
}
function createSimpleLogRecordProcessorFromConfig(reg, properties) {
	checkConfigUse("SimpleLogRecordProcessor", properties, ["exporter"]);
	const exporter = createLogRecordExporterFromConfig(reg, properties.exporter);
	return new _opentelemetry_sdk_logs.SimpleLogRecordProcessor({ exporter });
}
function createLogRecordProcessorFromConfig(reg, processor) {
	const [name, properties] = mustSingleEntry(processor, "LogRecordProcessor");
	const provider = reg["LogRecordProcessor"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown LogRecordProcessor name in configuration: "${name}"`);
}
function createLoggerProviderFromConfig(reg, resource, logger_provider, attribute_limits) {
	const processors = logger_provider.processors.map((p) => createLogRecordProcessorFromConfig(reg, p));
	const logRecordLimits = createLogRecordLimitsFromConfig(logger_provider.limits, attribute_limits);
	checkConfigUse("LoggerProvider", logger_provider, ["processors", "limits"]);
	return new _opentelemetry_sdk_logs.LoggerProvider({
		resource,
		processors,
		logRecordLimits
	});
}
function createSpanLimitsFromConfig(limits, attribute_limits) {
	if (!limits && !attribute_limits) return;
	return {
		attributeValueLengthLimit: limits?.attribute_value_length_limit ?? attribute_limits?.attribute_value_length_limit ?? void 0,
		attributeCountLimit: limits?.attribute_count_limit ?? attribute_limits?.attribute_count_limit ?? void 0,
		eventCountLimit: limits?.event_count_limit ?? void 0,
		linkCountLimit: limits?.link_count_limit ?? void 0,
		attributePerEventCountLimit: limits?.event_attribute_count_limit ?? void 0,
		attributePerLinkCountLimit: limits?.link_attribute_count_limit ?? void 0
	};
}
/**
* Map a declarative-config `temporality_preference` value to the enum the OTLP
* metric exporters expect. Returns undefined for an unspecified preference so
* the exporter falls back to its own default (cumulative).
*/
function aggregationTemporalityPreferenceFromConfig(temporality_preference) {
	if (temporality_preference == null) return;
	switch (temporality_preference) {
		case "delta": return _opentelemetry_exporter_metrics_otlp_http.AggregationTemporalityPreference.DELTA;
		case "low_memory": return _opentelemetry_exporter_metrics_otlp_http.AggregationTemporalityPreference.LOWMEMORY;
		case "cumulative": return _opentelemetry_exporter_metrics_otlp_http.AggregationTemporalityPreference.CUMULATIVE;
		default: throw new Error(`unknown temporality_preference value in configuration: ${temporality_preference}`);
	}
}
/**
* Map a declarative-config `default_histogram_aggregation` value to an
* AggregationSelector that applies the requested aggregation to histogram
* instruments and leaves all other instrument types at their default. Returns
* undefined for an unspecified value so the exporter uses its own default.
*/
function aggregationSelectorFromConfig(default_histogram_aggregation) {
	if (default_histogram_aggregation == null) return;
	let histoAggOpt;
	switch (default_histogram_aggregation) {
		case "base2_exponential_bucket_histogram":
			histoAggOpt = { type: _opentelemetry_sdk_metrics.AggregationType.EXPONENTIAL_HISTOGRAM };
			break;
		case "explicit_bucket_histogram":
			histoAggOpt = { type: _opentelemetry_sdk_metrics.AggregationType.EXPLICIT_BUCKET_HISTOGRAM };
			break;
		default: throw new Error(`unknown default_histogram_aggregation value in configuration: ${default_histogram_aggregation}`);
	}
	return (instrumentType) => instrumentType === _opentelemetry_sdk_metrics.InstrumentType.HISTOGRAM ? histoAggOpt : { type: _opentelemetry_sdk_metrics.AggregationType.DEFAULT };
}
function createConsoleMetricExporterFromConfig(_reg, properties) {
	checkConfigUse("ConsoleMetricExporter", properties, []);
	return new _opentelemetry_sdk_metrics.ConsoleMetricExporter();
}
function createHttpMetricExporterFromConfig(_reg, properties) {
	checkConfigUse("PushMetricExporter", properties, [
		"compression",
		"endpoint",
		"headers",
		"headers_list",
		"timeout",
		"tls",
		"temporality_preference",
		"default_histogram_aggregation",
		"encoding"
	]);
	const props = properties;
	const commonOpts = {
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? void 0,
		headers: (0, _opentelemetry_sdk_config.mergeHeadersConfig)(props?.headers, props?.headers_list),
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "PushMetricExporter.timeout"),
		httpAgentOptions: httpTlsOptionsFromConfig(props?.tls),
		temporalityPreference: aggregationTemporalityPreferenceFromConfig(props?.temporality_preference),
		aggregationPreference: aggregationSelectorFromConfig(props?.default_histogram_aggregation)
	};
	const encoding = props?.encoding ?? "protobuf";
	switch (encoding) {
		case "json": return new _opentelemetry_exporter_metrics_otlp_http.OTLPMetricExporter(commonOpts);
		case "protobuf": return new _opentelemetry_exporter_metrics_otlp_proto.OTLPMetricExporter(commonOpts);
		default: throw new Error(`unknown OtlpHttpMetricExporter encoding in configuration: "${encoding}"`);
	}
}
function createOtlpGrpcMetricExporterFromConfig(_reg, properties) {
	checkConfigUse("PushMetricExporter", properties, [
		"compression",
		"endpoint",
		"timeout",
		"tls",
		"headers",
		"headers_list",
		"temporality_preference",
		"default_histogram_aggregation"
	]);
	const props = properties;
	return new _opentelemetry_exporter_metrics_otlp_grpc.OTLPMetricExporter({
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? "http://localhost:4317",
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "PushMetricExporter.timeout"),
		credentials: grpcCredentialsFromConfig(props?.tls, props?.endpoint),
		metadata: getGrpcMetadataFromHeaders(props?.headers, props?.headers_list),
		temporalityPreference: aggregationTemporalityPreferenceFromConfig(props?.temporality_preference),
		aggregationPreference: aggregationSelectorFromConfig(props?.default_histogram_aggregation)
	});
}
/** exported for testing */
function createPushMetricExporterFromConfig(reg, exporter) {
	const [name, properties] = mustSingleEntry(exporter, "PushMetricExporter");
	const provider = reg["PushMetricExporter"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown PushMetricExporter name in configuration: "${name}"`);
}
function createMetricProducerFromConfig(reg, producer) {
	const [name, properties] = mustSingleEntry(producer, "MetricProducer");
	const provider = reg["MetricProducer"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown MetricProducer name in configuration: "${name}"`);
}
function createPeriodicMetricReaderFromConfig(reg, periodic) {
	const exporter = createPushMetricExporterFromConfig(reg, periodic.exporter);
	const metricProducers = periodic.producers?.map((producer) => createMetricProducerFromConfig(reg, producer));
	checkConfigUse("PeriodicMetricReader", periodic, [
		"exporter",
		"producers",
		"interval",
		"timeout",
		"max_export_batch_size/development"
	]);
	return new _opentelemetry_sdk_metrics.PeriodicExportingMetricReader({
		exportIntervalMillis: periodic.interval ?? 6e4,
		exportTimeoutMillis: validateExportTimeoutConfig(periodic?.timeout, "PeriodicExportingMetricReader.timeout") ?? 3e4,
		exporter,
		metricProducers,
		maxExportBatchSize: periodic["max_export_batch_size/development"] ?? void 0
	});
}
function createPullMetricReaderFromConfig(reg, pull) {
	checkConfigUse("PullMetricReader", pull, ["exporter", "producers"]);
	const metricProducers = pull.producers?.map((producer) => createMetricProducerFromConfig(reg, producer));
	const [name, properties] = mustSingleEntry(pull.exporter, "PullMetricExporter");
	switch (name) {
		case "prometheus/development": {
			checkConfigUse("ExperimentalPrometheusMetricExporterConfigModel", properties, [
				"host",
				"port",
				"scope_info_enabled",
				"target_info_enabled/development"
			]);
			const props = properties;
			return new _opentelemetry_exporter_prometheus.PrometheusExporter({
				host: props?.host ?? "localhost",
				port: props?.port ?? 9464,
				withoutScopeInfo: props?.scope_info_enabled != null ? !props.scope_info_enabled : void 0,
				withoutTargetInfo: props?.["target_info_enabled/development"] != null ? !props["target_info_enabled/development"] : void 0,
				metricProducers
			});
		}
		default: throw new Error(`unknown PullMetricReader name in configuration: "${name}"`);
	}
}
function createMetricReaderFromConfig(reg, reader) {
	const [name, properties] = mustSingleEntry(reader, "MetricReader");
	switch (name) {
		case "periodic": return createPeriodicMetricReaderFromConfig(reg, properties);
		case "pull": return createPullMetricReaderFromConfig(reg, properties);
		default: throw new Error(`unknown MetricReader type in configuration: "${Object.keys(reader)[0]}"`);
	}
}
function instrumentTypeFromConfig(instrument_type) {
	switch (instrument_type) {
		case "counter": return _opentelemetry_sdk_metrics.InstrumentType.COUNTER;
		case "gauge": return _opentelemetry_sdk_metrics.InstrumentType.GAUGE;
		case "histogram": return _opentelemetry_sdk_metrics.InstrumentType.HISTOGRAM;
		case "observable_counter": return _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_COUNTER;
		case "observable_gauge": return _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_GAUGE;
		case "observable_up_down_counter": return _opentelemetry_sdk_metrics.InstrumentType.OBSERVABLE_UP_DOWN_COUNTER;
		case "up_down_counter": return _opentelemetry_sdk_metrics.InstrumentType.UP_DOWN_COUNTER;
		default: throw new Error(`unknown InstrumentType: ${instrument_type}`);
	}
}
function createAggregationOptionFromConfig(aggregation) {
	const [name, properties] = mustSingleEntry(aggregation, "Aggregation");
	switch (name) {
		case "default": return { type: _opentelemetry_sdk_metrics.AggregationType.DEFAULT };
		case "drop": return { type: _opentelemetry_sdk_metrics.AggregationType.DROP };
		case "explicit_bucket_histogram": {
			checkConfigUse("ExplicitBucketHistogramAggregation", properties, ["record_min_max", "boundaries"]);
			const props = properties;
			return {
				type: _opentelemetry_sdk_metrics.AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
				options: {
					recordMinMax: props?.record_min_max ?? true,
					boundaries: props?.boundaries ?? [
						0,
						5,
						10,
						25,
						50,
						75,
						100,
						250,
						500,
						750,
						1e3,
						2500,
						5e3,
						7500,
						1e4
					]
				}
			};
		}
		case "base2_exponential_bucket_histogram": {
			checkConfigUse("Base2ExponentialBucketHistogramAggregation", properties, ["record_min_max", "max_size"]);
			const props = properties;
			return {
				type: _opentelemetry_sdk_metrics.AggregationType.EXPONENTIAL_HISTOGRAM,
				options: {
					recordMinMax: props?.record_min_max ?? void 0,
					maxSize: props?.max_size ?? void 0
				}
			};
		}
		case "last_value": return { type: _opentelemetry_sdk_metrics.AggregationType.LAST_VALUE };
		case "sum": return { type: _opentelemetry_sdk_metrics.AggregationType.SUM };
		default: throw new Error(`unknown Aggregation name in configuration: "${name}"`);
	}
}
function createViewOptionsFromConfig(view) {
	const viewOptions = {};
	checkConfigUse("View", view, ["selector", "stream"]);
	checkConfigUse("ViewSelector", view.selector, [
		"instrument_name",
		"instrument_type",
		"unit",
		"meter_name",
		"meter_version",
		"meter_schema_url"
	]);
	if (view.selector.instrument_name) viewOptions.instrumentName = view.selector.instrument_name;
	if (view.selector.instrument_type) viewOptions.instrumentType = instrumentTypeFromConfig(view.selector.instrument_type);
	if (view.selector.unit) viewOptions.instrumentUnit = view.selector.unit;
	if (view.selector.meter_name) viewOptions.meterName = view.selector.meter_name;
	if (view.selector.meter_version) viewOptions.meterVersion = view.selector.meter_version;
	if (view.selector.meter_schema_url) viewOptions.meterSchemaUrl = view.selector.meter_schema_url;
	checkConfigUse("ViewStream", view.stream, [
		"name",
		"description",
		"aggregation",
		"aggregation_cardinality_limit",
		"attribute_keys"
	]);
	if (view.stream.name) viewOptions.name = view.stream.name;
	if (view.stream.description != null) viewOptions.description = view.stream.description;
	if (view.stream.aggregation) viewOptions.aggregation = createAggregationOptionFromConfig(view.stream.aggregation);
	viewOptions.aggregationCardinalityLimit = view.stream.aggregation_cardinality_limit ?? void 0;
	if (view.stream.attribute_keys) {
		const processors = [];
		if (view.stream.attribute_keys.included && view.stream.attribute_keys.included.length > 0) {
			const unsupportedKeys = view.stream.attribute_keys.included.filter((k) => k.includes("*") || k.includes("?"));
			if (unsupportedKeys.length > 0) throw new Error(`invalid /meter_provider/views/?/stream/attribute_keys/included in configuration: do not support wildcards: "${unsupportedKeys.join("\", \"")}"`);
			processors.push((0, _opentelemetry_sdk_metrics.createAllowListAttributesProcessor)(view.stream.attribute_keys.included));
		}
		if (view.stream.attribute_keys.excluded && view.stream.attribute_keys.excluded.length > 0) {
			const unsupportedKeys = view.stream.attribute_keys.excluded.filter((k) => k.includes("*") || k.includes("?"));
			if (unsupportedKeys.length > 0) throw new Error(`invalid /meter_provider/views/?/stream/attribute_keys/excluded in configuration: do not support wildcards: "${unsupportedKeys.join("\", \"")}"`);
			processors.push((0, _opentelemetry_sdk_metrics.createDenyListAttributesProcessor)(view.stream.attribute_keys.excluded));
		}
		if (processors.length > 0) viewOptions.attributesProcessors = processors;
	}
	return viewOptions;
}
function createMeterProviderFromConfig(reg, resource, meter_provider) {
	const viewMatchingMode = meter_provider["view_matching_mode/development"] ?? void 0;
	if (viewMatchingMode !== void 0 && viewMatchingMode !== "independent" && viewMatchingMode !== "composable") throw new Error(`unknown view_matching_mode/development in configuration: "${String(viewMatchingMode)}"`);
	const views = meter_provider.views?.map(createViewOptionsFromConfig);
	checkConfigUse("MeterProvider", meter_provider, [
		"readers",
		"views",
		"view_matching_mode/development"
	]);
	const readers = meter_provider.readers.map((reader) => createMetricReaderFromConfig(reg, reader));
	return new _opentelemetry_sdk_metrics.MeterProvider({
		resource,
		readers,
		views,
		viewMatchingMode
	});
}
function createConsoleSpanExporterFromConfig(_reg, properties) {
	checkConfigUse("ConsoleSpanExporter", properties, []);
	return new _opentelemetry_sdk_trace.ConsoleSpanExporter();
}
function createHttpSpanExporterFromConfig(_reg, properties) {
	checkConfigUse("OtlpHttpExporter", properties, [
		"compression",
		"endpoint",
		"headers",
		"headers_list",
		"timeout",
		"tls",
		"encoding"
	]);
	const props = properties;
	const commonOpts = {
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? void 0,
		headers: (0, _opentelemetry_sdk_config.mergeHeadersConfig)(props?.headers, props?.headers_list),
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "OtlpHttpExporter.timeout"),
		httpAgentOptions: httpTlsOptionsFromConfig(props?.tls)
	};
	const encoding = props?.encoding ?? "protobuf";
	switch (encoding) {
		case "json": return new _opentelemetry_exporter_trace_otlp_http.OTLPTraceExporter(commonOpts);
		case "protobuf": return new _opentelemetry_exporter_trace_otlp_proto.OTLPTraceExporter(commonOpts);
		default: throw new Error(`unknown OtlpHttpExporter encoding in configuration: "${encoding}"`);
	}
}
function createOtlpGrpcSpanExporterFromConfig(_reg, properties) {
	checkConfigUse("OtlpGrpcExporter", properties, [
		"compression",
		"endpoint",
		"timeout",
		"tls",
		"headers",
		"headers_list"
	]);
	const props = properties;
	return new _opentelemetry_exporter_trace_otlp_grpc.OTLPTraceExporter({
		compression: props?.compression === "gzip" ? _opentelemetry_otlp_exporter_base.CompressionAlgorithm.GZIP : _opentelemetry_otlp_exporter_base.CompressionAlgorithm.NONE,
		url: props?.endpoint ?? "http://localhost:4317",
		timeoutMillis: validateExportTimeoutConfig(props?.timeout, "OtlpGrpcExporter.timeout"),
		credentials: grpcCredentialsFromConfig(props?.tls, props?.endpoint),
		metadata: getGrpcMetadataFromHeaders(props?.headers, props?.headers_list)
	});
}
function createSpanExporterFromConfig(reg, exporter) {
	const [name, properties] = mustSingleEntry(exporter, "SpanExporter");
	const provider = reg["SpanExporter"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown SpanExporter name in configuration: "${name}"`);
}
function createBatchSpanProcessorFromConfig(reg, properties) {
	checkConfigUse("BatchSpanProcessor", properties, [
		"exporter",
		"max_queue_size",
		"max_export_batch_size",
		"schedule_delay",
		"export_timeout"
	]);
	const props = properties;
	const exporter = createSpanExporterFromConfig(reg, props.exporter);
	return new _opentelemetry_sdk_trace.BatchSpanProcessor({
		exporter,
		maxQueueSize: props.max_queue_size ?? void 0,
		maxExportBatchSize: props.max_export_batch_size ?? void 0,
		scheduledDelayMillis: props.schedule_delay ?? void 0,
		exportTimeoutMillis: validateExportTimeoutConfig(props.export_timeout, "BatchSpanProcessor.export_timeout")
	});
}
function createSimpleSpanProcessorFromConfig(reg, properties) {
	checkConfigUse("SimpleSpanProcessor", properties, ["exporter"]);
	const exporter = createSpanExporterFromConfig(reg, properties.exporter);
	return new _opentelemetry_sdk_trace.SimpleSpanProcessor({ exporter });
}
function createSpanProcessorFromConfig(reg, processor) {
	const [name, properties] = mustSingleEntry(processor, "SpanProcessor");
	const provider = reg["SpanProcessor"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown SpanProcessor name in configuration: "${name}"`);
}
function createAlwaysRecordSamplerFromConfig(reg, properties) {
	checkConfigUse("AlwaysRecordSampler", properties, ["root"]);
	return (0, _opentelemetry_sdk_trace.createAlwaysRecordSampler)(mustCreateSamplerFromConfig(reg, properties.root));
}
function createTraceIdRatioBasedSamplerFromConfig(_reg, properties) {
	checkConfigUse("TraceIdRatioBasedSampler", properties, ["ratio"]);
	return new _opentelemetry_sdk_trace.TraceIdRatioBasedSampler(properties?.ratio ?? 1);
}
function createParentBasedSamplerFromConfig(reg, properties) {
	checkConfigUse("ParentBasedSampler", properties, [
		"root",
		"remote_parent_sampled",
		"remote_parent_not_sampled",
		"local_parent_sampled",
		"local_parent_not_sampled"
	]);
	const props = properties;
	return new _opentelemetry_sdk_trace.ParentBasedSampler({
		root: createSamplerFromConfig(reg, props?.root) ?? new _opentelemetry_sdk_trace.AlwaysOnSampler(),
		remoteParentSampled: createSamplerFromConfig(reg, props?.remote_parent_sampled),
		remoteParentNotSampled: createSamplerFromConfig(reg, props?.remote_parent_not_sampled),
		localParentSampled: createSamplerFromConfig(reg, props?.local_parent_sampled),
		localParentNotSampled: createSamplerFromConfig(reg, props?.local_parent_not_sampled)
	});
}
/**
* Returns a Sampler for the `tracer_provider.sampler` in configuration,
* or `undefined` if not set.
*
* Exported for testing.
*/
function createSamplerFromConfig(reg, samplerConfig) {
	if (!samplerConfig) return;
	return mustCreateSamplerFromConfig(reg, samplerConfig);
}
function mustCreateSamplerFromConfig(reg, samplerConfig) {
	const [name, properties] = mustSingleEntry(samplerConfig, "Sampler");
	const provider = reg["Sampler"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown Sampler name in configuration: "${name}"`);
}
function createIdGeneratorFromConfig(reg, id_generator) {
	if (!id_generator) return;
	const [name, properties] = mustSingleEntry(id_generator, "IdGenerator");
	const provider = reg["IdGenerator"]?.[name];
	if (provider) return provider(reg, properties);
	else throw new Error(`unknown IdGenerator name in configuration: "${name}"`);
}
function matchesWildcardPattern(name, pattern) {
	const matches = new Array(pattern.length + 1).fill(false);
	matches[0] = true;
	for (let i = 0; i < pattern.length; i++) matches[i + 1] = matches[i] && pattern[i] === "*";
	for (const character of name) {
		let previous = matches[0];
		matches[0] = false;
		for (let i = 0; i < pattern.length; i++) {
			const previousMatch = matches[i + 1];
			matches[i + 1] = pattern[i] === "*" ? matches[i] || previousMatch : previous && (pattern[i] === "?" || pattern[i] === character);
			previous = previousMatch;
		}
	}
	return matches[pattern.length];
}
function createExperimentalTracerConfigFromConfig(config) {
	checkConfigUse("ExperimentalTracerConfig", config, ["enabled"]);
	return { enabled: config?.enabled ?? void 0 };
}
function createTracerConfiguratorFromConfig(config) {
	if (!config) return;
	checkConfigUse("ExperimentalTracerConfigurator", config, ["default_config", "tracers"]);
	const defaultConfig = createExperimentalTracerConfigFromConfig(config.default_config);
	const matchers = (config.tracers ?? []).map((matcher) => {
		checkConfigUse("ExperimentalTracerMatcherAndConfig", matcher, ["name", "config"]);
		return {
			name: matcher.name,
			pattern: Array.from(matcher.name),
			config: createExperimentalTracerConfigFromConfig(matcher.config)
		};
	});
	return (scope) => matchers.find((matcher) => scope.name === matcher.name || matchesWildcardPattern(scope.name, matcher.pattern))?.config ?? defaultConfig;
}
function createTracerProviderFromConfig(reg, resource, tracer_provider, attribute_limits) {
	const spanProcessors = tracer_provider.processors.map((p) => createSpanProcessorFromConfig(reg, p));
	const spanLimits = createSpanLimitsFromConfig(tracer_provider.limits, attribute_limits);
	const sampler = createSamplerFromConfig(reg, tracer_provider.sampler);
	const idGenerator = createIdGeneratorFromConfig(reg, tracer_provider.id_generator);
	const tracerConfigurator = createTracerConfiguratorFromConfig(tracer_provider["tracer_configurator/development"]);
	checkConfigUse("TracerProvider", tracer_provider, [
		"processors",
		"limits",
		"sampler",
		"id_generator",
		"tracer_configurator/development"
	]);
	return new _opentelemetry_sdk_trace.TracerProvider({
		resource,
		spanProcessors,
		spanLimits,
		sampler,
		idGenerator,
		tracerConfigurator
	});
}
function getBuiltinComponentProviderRegistry() {
	return {
		ExperimentalResourceDetector: {
			host: () => new CompositeResourceDetector([_opentelemetry_resources.hostDetector, _opentelemetry_resources.osDetector]),
			process: () => _opentelemetry_resources.processDetector,
			service: () => new CompositeResourceDetector([_opentelemetry_resources.serviceNameEnvDetector, _opentelemetry_resources.serviceInstanceIdDetector])
		},
		TextMapPropagator: {
			tracecontext: () => new _opentelemetry_core.W3CTraceContextPropagator(),
			baggage: () => new _opentelemetry_core.W3CBaggagePropagator(),
			b3: () => new _opentelemetry_propagator_b3.B3Propagator(),
			b3multi: () => new _opentelemetry_propagator_b3.B3Propagator({ injectEncoding: _opentelemetry_propagator_b3.B3InjectEncoding.MULTI_HEADER })
		},
		SpanExporter: {
			console: createConsoleSpanExporterFromConfig,
			otlp_http: createHttpSpanExporterFromConfig,
			otlp_grpc: createOtlpGrpcSpanExporterFromConfig
		},
		SpanProcessor: {
			batch: createBatchSpanProcessorFromConfig,
			simple: createSimpleSpanProcessorFromConfig
		},
		Sampler: {
			always_off: () => new _opentelemetry_sdk_trace.AlwaysOffSampler(),
			always_on: () => new _opentelemetry_sdk_trace.AlwaysOnSampler(),
			always_record: createAlwaysRecordSamplerFromConfig,
			trace_id_ratio_based: createTraceIdRatioBasedSamplerFromConfig,
			parent_based: createParentBasedSamplerFromConfig
		},
		IdGenerator: { random: () => new _opentelemetry_sdk_trace.RandomIdGenerator() },
		PushMetricExporter: {
			console: createConsoleMetricExporterFromConfig,
			otlp_http: createHttpMetricExporterFromConfig,
			otlp_grpc: createOtlpGrpcMetricExporterFromConfig
		},
		LogRecordExporter: {
			console: createConsoleLogRecordExporterFromConfig,
			otlp_http: createHttpLogRecordExporterFromConfig,
			otlp_grpc: createOtlpGrpcLogRecordExporterFromConfig
		},
		LogRecordProcessor: {
			batch: createBatchLogRecordProcessorFromConfig,
			simple: createSimpleLogRecordProcessorFromConfig
		}
	};
}
exports.createIdGeneratorFromConfig = createIdGeneratorFromConfig;
exports.createLogRecordExporterFromConfig = createLogRecordExporterFromConfig;
exports.createLogRecordLimitsFromConfig = createLogRecordLimitsFromConfig;
exports.createLogRecordProcessorFromConfig = createLogRecordProcessorFromConfig;
exports.createLoggerProviderFromConfig = createLoggerProviderFromConfig;
exports.createMeterProviderFromConfig = createMeterProviderFromConfig;
exports.createPropagatorFromConfig = createPropagatorFromConfig;
exports.createPushMetricExporterFromConfig = createPushMetricExporterFromConfig;
exports.createResourceFromConfig = createResourceFromConfig;
exports.createSamplerFromConfig = createSamplerFromConfig;
exports.createSpanLimitsFromConfig = createSpanLimitsFromConfig;
exports.createTracerProviderFromConfig = createTracerProviderFromConfig;
exports.getBuiltinComponentProviderRegistry = getBuiltinComponentProviderRegistry;

//# sourceMappingURL=create-from-config.cjs.map