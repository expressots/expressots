let _opentelemetry_sdk_config = require("@opentelemetry/sdk-config");
let _opentelemetry_api_config = require("@opentelemetry/api-config");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_context_async_hooks = require("@opentelemetry/context-async-hooks");
let _opentelemetry_core = require("@opentelemetry/core");
const require_diag = require("./diag.cjs");
const require_create_from_env = require("./create-from-env.cjs");
const require_create_from_config = require("./create-from-config.cjs");
const require_component_provider = require("./component-provider.cjs");
const require_settle_all = require("./settle-all.cjs");
// src/start.ts
const NOOP_SDK = { shutdown: async () => {} };
/**
* @deprecated use `startNodeSdk`
*/
function startNodeSDK(sdkOptions) {
	return startNodeSdk(sdkOptions);
}
/**
* @experimental Function to start the OpenTelemetry Node SDK
* @param sdkOptions
*/
function startNodeSdk(sdkOptions) {
	const configFile = (0, _opentelemetry_core.getStringFromEnv)("OTEL_CONFIG_FILE");
	if (configFile) return startNodeSdkFromConfig({
		...sdkOptions,
		configFile
	});
	else return startNodeSdkFromEnv(sdkOptions);
}
function startNodeSdkFromEnv(opts) {
	if ((0, _opentelemetry_core.getBooleanFromEnv)("OTEL_SDK_DISABLED")) return NOOP_SDK;
	const logLevelStr = opts?.logLevel ?? (0, _opentelemetry_core.getStringFromEnv)("OTEL_LOG_LEVEL") ?? "info";
	const logLevel = (0, _opentelemetry_core.diagLogLevelFromString)(logLevelStr);
	_opentelemetry_api.diag.setLogger(new _opentelemetry_api.DiagConsoleLogger(), { logLevel });
	const instrumentations = opts?.instrumentations?.flat();
	if (instrumentations) (0, _opentelemetry_instrumentation.registerInstrumentations)({ instrumentations });
	const toShutdown = [];
	try {
		const contextManager = new _opentelemetry_context_async_hooks.AsyncLocalStorageContextManager();
		contextManager.enable();
		const propagator = require_create_from_env.createPropagatorFromOptsAndEnv(opts);
		const resource = require_create_from_env.createResourceFromOptsAndEnv(opts);
		const sdkMetricsEnabled = (0, _opentelemetry_core.getBooleanFromEnv)("OTEL_NODE_EXPERIMENTAL_SDK_METRICS");
		const meterProvider = require_create_from_env.createMeterProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled);
		if (meterProvider) toShutdown.push(meterProvider);
		const tracerProvider = require_create_from_env.createTracerProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled ? meterProvider : void 0);
		if (tracerProvider) toShutdown.push(tracerProvider);
		const loggerProvider = require_create_from_env.createLoggerProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled ? meterProvider : void 0);
		if (loggerProvider) toShutdown.push(loggerProvider);
		_opentelemetry_api.context.setGlobalContextManager(contextManager);
		if (propagator) _opentelemetry_api.propagation.setGlobalPropagator(propagator);
		if (meterProvider) {
			_opentelemetry_api.metrics.setGlobalMeterProvider(meterProvider);
			if (instrumentations) for (const instr of instrumentations) instr.setMeterProvider(_opentelemetry_api.metrics.getMeterProvider());
		}
		if (tracerProvider) _opentelemetry_api.trace.setGlobalTracerProvider(tracerProvider);
		if (loggerProvider) _opentelemetry_api.logs.setGlobalLoggerProvider(loggerProvider);
	} catch (createErr) {
		toShutdown.map((ts) => {
			ts.shutdown();
		});
		_opentelemetry_api.diag.error(`Could not create OpenTelemetry SDK, SDK will not be setup: ${createErr.message}`);
		return NOOP_SDK;
	}
	const shutdownFn = () => require_settle_all.settleAll(toShutdown.map((ts) => () => ts.shutdown()));
	return { shutdown: shutdownFn };
}
function startNodeSdkFromConfig(opts) {
	const reg = require_component_provider.mergeComponentProviderRegistries(require_create_from_config.getBuiltinComponentProviderRegistry(), opts.componentProviderRegistries);
	let config;
	try {
		config = (0, _opentelemetry_sdk_config.parseConfigFile)(opts.configFile);
		if (opts.customizeConfig) opts.customizeConfig(config);
	} catch (configErr) {
		const logLevel = require_diag.diagLogLevelFromSeverityNumberConfig();
		_opentelemetry_api.diag.setLogger(new _opentelemetry_api.DiagConsoleLogger(), { logLevel });
		_opentelemetry_api.diag.error(`Could not load OpenTelemetry configuration, SDK will not be setup: ${configErr.message}`);
		return NOOP_SDK;
	}
	if (config.disabled) return NOOP_SDK;
	const logLevel = require_diag.diagLogLevelFromSeverityNumberConfig(config.log_level);
	_opentelemetry_api.diag.setLogger(new _opentelemetry_api.DiagConsoleLogger(), { logLevel });
	let components;
	try {
		components = createFromConfig(reg, config);
	} catch (createErr) {
		_opentelemetry_api.diag.error(`Could not create OpenTelemetry SDK from configuration, SDK will not be setup: ${createErr.message}`);
		return NOOP_SDK;
	}
	if (components.contextManager) _opentelemetry_api.context.setGlobalContextManager(components.contextManager);
	if (components.configProvider) _opentelemetry_api_config.config.setGlobalConfigProvider(components.configProvider);
	if (components.loggerProvider) _opentelemetry_api.logs.setGlobalLoggerProvider(components.loggerProvider);
	if (components.meterProvider) _opentelemetry_api.metrics.setGlobalMeterProvider(components.meterProvider);
	if (components.tracerProvider) _opentelemetry_api.trace.setGlobalTracerProvider(components.tracerProvider);
	if (components.propagator) _opentelemetry_api.propagation.setGlobalPropagator(components.propagator);
	(0, _opentelemetry_instrumentation.registerInstrumentations)({ instrumentations: opts.instrumentations?.flat() ?? [] });
	const shutdownFn = () => {
		const shutdowns = [];
		for (const provider of [
			components.loggerProvider,
			components.meterProvider,
			components.tracerProvider
		]) if (provider) shutdowns.push(() => provider.shutdown());
		return require_settle_all.settleAll(shutdowns);
	};
	return { shutdown: shutdownFn };
}
/**
* Interpret configuration model and return SDK components.
*/
function createFromConfig(reg, config) {
	const components = {};
	try {
		components.contextManager = new _opentelemetry_context_async_hooks.AsyncLocalStorageContextManager();
		components.contextManager.enable();
		const resource = require_create_from_config.createResourceFromConfig(reg, config.resource);
		if (config.propagator) components.propagator = require_create_from_config.createPropagatorFromConfig(reg, config.propagator);
		components.configProvider = (0, _opentelemetry_sdk_config.createConfigProvider)(config);
		if (config.logger_provider) components.loggerProvider = require_create_from_config.createLoggerProviderFromConfig(reg, resource, config.logger_provider, config.attribute_limits);
		if (config.meter_provider) components.meterProvider = require_create_from_config.createMeterProviderFromConfig(reg, resource, config.meter_provider);
		if (config.tracer_provider) components.tracerProvider = require_create_from_config.createTracerProviderFromConfig(reg, resource, config.tracer_provider, config.attribute_limits);
		return components;
	} catch (createErr) {
		if (components.loggerProvider) components.loggerProvider.shutdown();
		if (components.meterProvider) components.meterProvider.shutdown();
		if (components.tracerProvider) components.tracerProvider.shutdown();
		throw createErr;
	}
}
exports.NOOP_SDK = NOOP_SDK;
exports.startNodeSDK = startNodeSDK;
exports.startNodeSdk = startNodeSdk;

//# sourceMappingURL=start.cjs.map