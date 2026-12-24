import { DiagConsoleLogger, diag, logs, metrics, trace } from "@opentelemetry/api";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { defaultResource, detectResources, envDetector, hostDetector, osDetector, processDetector, resourceFromAttributes, serviceInstanceIdDetector } from "@opentelemetry/resources";
import { ConsoleLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPLogExporter as OTLPLogExporter$1 } from "@opentelemetry/exporter-logs-otlp-grpc";
import { OTLPLogExporter as OTLPLogExporter$2 } from "@opentelemetry/exporter-logs-otlp-proto";
import { MeterProvider } from "@opentelemetry/sdk-metrics";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import { settleAll } from "./settle-all.mjs";
import { diagLogLevelFromString, getBooleanFromEnv, getStringFromEnv, getStringListFromEnv } from "@opentelemetry/core";
import { getBatchLogRecordProcessorFromEnv, getLoggerProviderConfigFromEnv, getMetricReadersFromEnv, getPropagatorFromEnv, getResourceDetectorsFromEnv, getSpanProcessorsFromEnv, setupContextManager, setupPropagator } from "./utils.mjs";
import { createBatchSpanProcessorFromEnv, createSamplerFromEnv, createSpanLimitsFromEnv } from "./create-from-env.mjs";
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
		if (getBooleanFromEnv("OTEL_SDK_DISABLED")) this._disabled = true;
		const logLevel = getStringFromEnv("OTEL_LOG_LEVEL");
		if (logLevel != null) diag.setLogger(new DiagConsoleLogger(), { logLevel: diagLogLevelFromString(logLevel) });
		this._configuration = configuration;
		this._resource = configuration.resource ?? defaultResource();
		this._autoDetectResources = configuration.autoDetectResources ?? true;
		if (!this._autoDetectResources) this._resourceDetectors = [];
		else if (configuration.resourceDetectors != null) this._resourceDetectors = configuration.resourceDetectors;
		else if (getStringFromEnv("OTEL_NODE_RESOURCE_DETECTORS")) this._resourceDetectors = getResourceDetectorsFromEnv();
		else this._resourceDetectors = [
			serviceInstanceIdDetector,
			processDetector,
			hostDetector,
			osDetector,
			envDetector
		];
		this._serviceName = configuration.serviceName;
		if (configuration.logRecordProcessors) this._loggerProviderConfig = { logRecordProcessors: configuration.logRecordProcessors };
		if (configuration.metricReaders) this._meterProviderConfig = {
			readers: configuration.metricReaders,
			views: configuration.views
		};
		else this._meterProviderConfig = {
			readers: getMetricReadersFromEnv(),
			views: configuration.views
		};
		this._instrumentations = configuration.instrumentations?.flat() ?? [];
	}
	/**
	* Call this method to construct SDK components and register them with the OpenTelemetry API.
	*/
	start() {
		if (this._disabled) return;
		registerInstrumentations({ instrumentations: this._instrumentations });
		setupContextManager(this._configuration?.contextManager);
		setupPropagator(this._configuration?.textMapPropagator === null ? null : this._configuration?.textMapPropagator ?? getPropagatorFromEnv());
		if (this._autoDetectResources) {
			const internalConfig = { detectors: this._resourceDetectors };
			this._resource = this._resource.merge(detectResources(internalConfig));
		}
		this._resource = this._serviceName === void 0 ? this._resource : this._resource.merge(resourceFromAttributes({ [ATTR_SERVICE_NAME]: this._serviceName }));
		const sdkMetricsEnabled = getBooleanFromEnv("OTEL_NODE_EXPERIMENTAL_SDK_METRICS");
		if (this._meterProviderConfig?.readers && this._meterProviderConfig.readers.length > 0) {
			const meterProvider = new MeterProvider({
				resource: this._resource,
				views: this._meterProviderConfig?.views ?? [],
				readers: this._meterProviderConfig.readers,
				sdkMetricsEnabled
			});
			this._meterProvider = meterProvider;
			metrics.setGlobalMeterProvider(meterProvider);
			for (const instrumentation of this._instrumentations) instrumentation.setMeterProvider(metrics.getMeterProvider());
		}
		let spanProcessors;
		if (this._configuration?.spanProcessors) spanProcessors = this._configuration.spanProcessors;
		else if (this._configuration?.traceExporter) spanProcessors = [createBatchSpanProcessorFromEnv(this._configuration.traceExporter, sdkMetricsEnabled ? this._meterProvider : void 0)];
		else spanProcessors = getSpanProcessorsFromEnv(sdkMetricsEnabled ? this._meterProvider : void 0);
		if (spanProcessors.length > 0) {
			this._tracerProvider = new TracerProvider({
				sampler: this._configuration?.sampler ?? createSamplerFromEnv(),
				spanLimits: {
					...createSpanLimitsFromEnv(),
					...this._configuration?.spanLimits
				},
				resource: this._resource,
				meterProvider: sdkMetricsEnabled ? this._meterProvider : void 0,
				idGenerator: this._configuration?.idGenerator,
				spanProcessors
			});
			trace.setGlobalTracerProvider(this._tracerProvider);
		}
		if (!this._loggerProviderConfig) this.configureLoggerProviderFromEnv(sdkMetricsEnabled ? this._meterProvider : void 0);
		if (this._loggerProviderConfig) {
			const loggerProvider = new LoggerProvider({
				...getLoggerProviderConfigFromEnv(),
				resource: this._resource,
				processors: this._loggerProviderConfig.logRecordProcessors,
				meterProvider: sdkMetricsEnabled ? this._meterProvider : void 0
			});
			this._loggerProvider = loggerProvider;
			logs.setGlobalLoggerProvider(loggerProvider);
		}
	}
	shutdown() {
		const shutdowns = [];
		for (const provider of [
			this._tracerProvider,
			this._loggerProvider,
			this._meterProvider
		]) if (provider) shutdowns.push(() => provider.shutdown());
		return settleAll(shutdowns);
	}
	configureLoggerProviderFromEnv(meterProvider) {
		const enabledExporters = Array.from(new Set(getStringListFromEnv("OTEL_LOGS_EXPORTER") ?? []));
		if (enabledExporters.length === 0) {
			diag.debug("OTEL_LOGS_EXPORTER is empty. Using default otlp exporter.");
			enabledExporters.push("otlp");
		}
		if (enabledExporters.includes("none")) {
			diag.info("OTEL_LOGS_EXPORTER contains \"none\". Logger provider will not be initialized.");
			return;
		}
		const exporters = [];
		enabledExporters.forEach((exporter) => {
			if (exporter === "otlp") {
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
			} else if (exporter === "console") exporters.push(new ConsoleLogRecordExporter());
			else diag.warn(`Unsupported OTEL_LOGS_EXPORTER value: "${exporter}". Supported values are: otlp, console, none.`);
		});
		if (exporters.length > 0) this._loggerProviderConfig = { logRecordProcessors: exporters.map((exporter) => {
			if (exporter instanceof ConsoleLogRecordExporter) return new SimpleLogRecordProcessor({
				exporter,
				selfObsMeterProvider: meterProvider
			});
			else return getBatchLogRecordProcessorFromEnv(exporter, meterProvider);
		}) };
	}
};
export { NodeSDK };

//# sourceMappingURL=sdk.mjs.map