let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_sdk_logs = require("@opentelemetry/sdk-logs");
let _opentelemetry_exporter_logs_otlp_http = require("@opentelemetry/exporter-logs-otlp-http");
let _opentelemetry_exporter_logs_otlp_grpc = require("@opentelemetry/exporter-logs-otlp-grpc");
let _opentelemetry_exporter_logs_otlp_proto = require("@opentelemetry/exporter-logs-otlp-proto");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
let _opentelemetry_sdk_trace = require("@opentelemetry/sdk-trace");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_settle_all = require("./settle-all.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
const require_utils = require("./utils.cjs");
const require_create_from_env = require("./create-from-env.cjs");
// src/sdk.ts
/**
* A setup helper for the OpenTelemetry SDKs (logs, metrics, traces).
* <p> After successful setup using {@link NodeSDK#start()}, use `@opentelemetry/api` to obtain the registered components.
* <p> Use the shutdown handler {@link NodeSDK#shutdown()} to ensure your telemetry is exported before the process exits.
*
* @example <caption> Register SDK by using environment variables </caption>
*    const nodeSdk = new NodeSDK(); // providing no options uses OTEL_* environment variables for SDK setup.
*    nodeSdk.start(); // registers all configured SDK components
* @example <caption> Override environment variable config with your own components </caption>
*    const nodeSdk = new NodeSDK({
*      // override the list of metric reader with your own options and ignore environment variable config
*      // explore the docs of other options to learn more!
*      metricReaders: [ new PeriodicExportingMetricReader({
*        exporter: new OTLPMetricsExporter()
*        })]
*    });
*    nodeSdk.start(); // registers all configured SDK components
*/
var NodeSDK = class {
	_loggerProviderConfig;
	_meterProviderConfig;
	_instrumentations;
	_resource;
	_resourceDetectors;
	_autoDetectResources;
	_tracerProvider;
	_loggerProvider;
	_meterProvider;
	_serviceName;
	_configuration;
	_disabled;
	/**
	* Create a new NodeJS SDK instance
	*/
	constructor(configuration = {}) {
		if ((0, _opentelemetry_core.getBooleanFromEnv)("OTEL_SDK_DISABLED")) this._disabled = true;
		const logLevel = (0, _opentelemetry_core.getStringFromEnv)("OTEL_LOG_LEVEL");
		if (logLevel != null) _opentelemetry_api.diag.setLogger(new _opentelemetry_api.DiagConsoleLogger(), { logLevel: (0, _opentelemetry_core.diagLogLevelFromString)(logLevel) });
		this._configuration = configuration;
		this._resource = configuration.resource ?? (0, _opentelemetry_resources.defaultResource)();
		this._autoDetectResources = configuration.autoDetectResources ?? true;
		if (!this._autoDetectResources) this._resourceDetectors = [];
		else if (configuration.resourceDetectors != null) this._resourceDetectors = configuration.resourceDetectors;
		else if ((0, _opentelemetry_core.getStringFromEnv)("OTEL_NODE_RESOURCE_DETECTORS")) this._resourceDetectors = require_utils.getResourceDetectorsFromEnv();
		else this._resourceDetectors = [
			_opentelemetry_resources.serviceInstanceIdDetector,
			_opentelemetry_resources.processDetector,
			_opentelemetry_resources.hostDetector,
			_opentelemetry_resources.osDetector,
			_opentelemetry_resources.envDetector
		];
		this._serviceName = configuration.serviceName;
		if (configuration.logRecordProcessors) this._loggerProviderConfig = { logRecordProcessors: configuration.logRecordProcessors };
		if (configuration.metricReaders) this._meterProviderConfig = {
			readers: configuration.metricReaders,
			views: configuration.views
		};
		else this._meterProviderConfig = {
			readers: require_utils.getMetricReadersFromEnv(),
			views: configuration.views
		};
		this._instrumentations = configuration.instrumentations?.flat() ?? [];
	}
	/**
	* Call this method to construct SDK components and register them with the OpenTelemetry API.
	*/
	start() {
		if (this._disabled) return;
		(0, _opentelemetry_instrumentation.registerInstrumentations)({ instrumentations: this._instrumentations });
		require_utils.setupContextManager(this._configuration?.contextManager);
		require_utils.setupPropagator(this._configuration?.textMapPropagator === null ? null : this._configuration?.textMapPropagator ?? require_utils.getPropagatorFromEnv());
		if (this._autoDetectResources) {
			const internalConfig = { detectors: this._resourceDetectors };
			this._resource = this._resource.merge((0, _opentelemetry_resources.detectResources)(internalConfig));
		}
		this._resource = this._serviceName === void 0 ? this._resource : this._resource.merge((0, _opentelemetry_resources.resourceFromAttributes)({ [_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME]: this._serviceName }));
		const sdkMetricsEnabled = (0, _opentelemetry_core.getBooleanFromEnv)("OTEL_NODE_EXPERIMENTAL_SDK_METRICS");
		if (this._meterProviderConfig?.readers && this._meterProviderConfig.readers.length > 0) {
			const meterProvider = new _opentelemetry_sdk_metrics.MeterProvider({
				resource: this._resource,
				views: this._meterProviderConfig?.views ?? [],
				readers: this._meterProviderConfig.readers,
				sdkMetricsEnabled
			});
			this._meterProvider = meterProvider;
			_opentelemetry_api.metrics.setGlobalMeterProvider(meterProvider);
			for (const instrumentation of this._instrumentations) instrumentation.setMeterProvider(_opentelemetry_api.metrics.getMeterProvider());
		}
		let spanProcessors;
		if (this._configuration?.spanProcessors) spanProcessors = this._configuration.spanProcessors;
		else if (this._configuration?.traceExporter) spanProcessors = [require_create_from_env.createBatchSpanProcessorFromEnv(this._configuration.traceExporter, sdkMetricsEnabled ? this._meterProvider : void 0)];
		else spanProcessors = require_utils.getSpanProcessorsFromEnv(sdkMetricsEnabled ? this._meterProvider : void 0);
		if (spanProcessors.length > 0) {
			this._tracerProvider = new _opentelemetry_sdk_trace.TracerProvider({
				sampler: this._configuration?.sampler ?? require_create_from_env.createSamplerFromEnv(),
				spanLimits: {
					...require_create_from_env.createSpanLimitsFromEnv(),
					...this._configuration?.spanLimits
				},
				resource: this._resource,
				meterProvider: sdkMetricsEnabled ? this._meterProvider : void 0,
				idGenerator: this._configuration?.idGenerator,
				spanProcessors
			});
			_opentelemetry_api.trace.setGlobalTracerProvider(this._tracerProvider);
		}
		if (!this._loggerProviderConfig) this.configureLoggerProviderFromEnv(sdkMetricsEnabled ? this._meterProvider : void 0);
		if (this._loggerProviderConfig) {
			const loggerProvider = new _opentelemetry_sdk_logs.LoggerProvider({
				...require_utils.getLoggerProviderConfigFromEnv(),
				resource: this._resource,
				processors: this._loggerProviderConfig.logRecordProcessors,
				meterProvider: sdkMetricsEnabled ? this._meterProvider : void 0
			});
			this._loggerProvider = loggerProvider;
			_opentelemetry_api.logs.setGlobalLoggerProvider(loggerProvider);
		}
	}
	shutdown() {
		const shutdowns = [];
		for (const provider of [
			this._tracerProvider,
			this._loggerProvider,
			this._meterProvider
		]) if (provider) shutdowns.push(() => provider.shutdown());
		return require_settle_all.settleAll(shutdowns);
	}
	configureLoggerProviderFromEnv(meterProvider) {
		const enabledExporters = Array.from(new Set((0, _opentelemetry_core.getStringListFromEnv)("OTEL_LOGS_EXPORTER") ?? []));
		if (enabledExporters.length === 0) {
			_opentelemetry_api.diag.debug("OTEL_LOGS_EXPORTER is empty. Using default otlp exporter.");
			enabledExporters.push("otlp");
		}
		if (enabledExporters.includes("none")) {
			_opentelemetry_api.diag.info("OTEL_LOGS_EXPORTER contains \"none\". Logger provider will not be initialized.");
			return;
		}
		const exporters = [];
		enabledExporters.forEach((exporter) => {
			if (exporter === "otlp") {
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
			} else if (exporter === "console") exporters.push(new _opentelemetry_sdk_logs.ConsoleLogRecordExporter());
			else _opentelemetry_api.diag.warn(`Unsupported OTEL_LOGS_EXPORTER value: "${exporter}". Supported values are: otlp, console, none.`);
		});
		if (exporters.length > 0) this._loggerProviderConfig = { logRecordProcessors: exporters.map((exporter) => {
			if (exporter instanceof _opentelemetry_sdk_logs.ConsoleLogRecordExporter) return new _opentelemetry_sdk_logs.SimpleLogRecordProcessor({
				exporter,
				selfObsMeterProvider: meterProvider
			});
			else return require_utils.getBatchLogRecordProcessorFromEnv(exporter, meterProvider);
		}) };
	}
};
exports.NodeSDK = NodeSDK;

//# sourceMappingURL=sdk.cjs.map