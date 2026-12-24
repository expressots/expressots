import { createConfigProvider, parseConfigFile } from "@opentelemetry/sdk-config";
import { config } from "@opentelemetry/api-config";
import { DiagConsoleLogger, context, diag, logs, metrics, propagation, trace } from "@opentelemetry/api";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { diagLogLevelFromString, getBooleanFromEnv, getStringFromEnv } from "@opentelemetry/core";
import { diagLogLevelFromSeverityNumberConfig } from "./diag.mjs";
import { createLoggerProviderFromOptsAndEnv, createMeterProviderFromOptsAndEnv, createPropagatorFromOptsAndEnv, createResourceFromOptsAndEnv, createTracerProviderFromOptsAndEnv } from "./create-from-env.mjs";
import { createLoggerProviderFromConfig, createMeterProviderFromConfig, createPropagatorFromConfig, createResourceFromConfig, createTracerProviderFromConfig, getBuiltinComponentProviderRegistry } from "./create-from-config.mjs";
import { mergeComponentProviderRegistries } from "./component-provider.mjs";
import { settleAll } from "./settle-all.mjs";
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
	const configFile = getStringFromEnv("OTEL_CONFIG_FILE");
	if (configFile) return startNodeSdkFromConfig({
		...sdkOptions,
		configFile
	});
	else return startNodeSdkFromEnv(sdkOptions);
}
function startNodeSdkFromEnv(opts) {
	if (getBooleanFromEnv("OTEL_SDK_DISABLED")) return NOOP_SDK;
	const logLevelStr = opts?.logLevel ?? getStringFromEnv("OTEL_LOG_LEVEL") ?? "info";
	const logLevel = diagLogLevelFromString(logLevelStr);
	diag.setLogger(new DiagConsoleLogger(), { logLevel });
	const instrumentations = opts?.instrumentations?.flat();
	if (instrumentations) registerInstrumentations({ instrumentations });
	const toShutdown = [];
	try {
		const contextManager = new AsyncLocalStorageContextManager();
		contextManager.enable();
		const propagator = createPropagatorFromOptsAndEnv(opts);
		const resource = createResourceFromOptsAndEnv(opts);
		const sdkMetricsEnabled = getBooleanFromEnv("OTEL_NODE_EXPERIMENTAL_SDK_METRICS");
		const meterProvider = createMeterProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled);
		if (meterProvider) toShutdown.push(meterProvider);
		const tracerProvider = createTracerProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled ? meterProvider : void 0);
		if (tracerProvider) toShutdown.push(tracerProvider);
		const loggerProvider = createLoggerProviderFromOptsAndEnv(resource, opts, sdkMetricsEnabled ? meterProvider : void 0);
		if (loggerProvider) toShutdown.push(loggerProvider);
		context.setGlobalContextManager(contextManager);
		if (propagator) propagation.setGlobalPropagator(propagator);
		if (meterProvider) {
			metrics.setGlobalMeterProvider(meterProvider);
			if (instrumentations) for (const instr of instrumentations) instr.setMeterProvider(metrics.getMeterProvider());
		}
		if (tracerProvider) trace.setGlobalTracerProvider(tracerProvider);
		if (loggerProvider) logs.setGlobalLoggerProvider(loggerProvider);
	} catch (createErr) {
		toShutdown.map((ts) => {
			ts.shutdown();
		});
		diag.error(`Could not create OpenTelemetry SDK, SDK will not be setup: ${createErr.message}`);
		return NOOP_SDK;
	}
	const shutdownFn = () => settleAll(toShutdown.map((ts) => () => ts.shutdown()));
	return { shutdown: shutdownFn };
}
function startNodeSdkFromConfig(opts) {
	const reg = mergeComponentProviderRegistries(getBuiltinComponentProviderRegistry(), opts.componentProviderRegistries);
	let config$1;
	try {
		config$1 = parseConfigFile(opts.configFile);
		if (opts.customizeConfig) opts.customizeConfig(config$1);
	} catch (configErr) {
		const logLevel = diagLogLevelFromSeverityNumberConfig();
		diag.setLogger(new DiagConsoleLogger(), { logLevel });
		diag.error(`Could not load OpenTelemetry configuration, SDK will not be setup: ${configErr.message}`);
		return NOOP_SDK;
	}
	if (config$1.disabled) return NOOP_SDK;
	const logLevel = diagLogLevelFromSeverityNumberConfig(config$1.log_level);
	diag.setLogger(new DiagConsoleLogger(), { logLevel });
	let components;
	try {
		components = createFromConfig(reg, config$1);
	} catch (createErr) {
		diag.error(`Could not create OpenTelemetry SDK from configuration, SDK will not be setup: ${createErr.message}`);
		return NOOP_SDK;
	}
	if (components.contextManager) context.setGlobalContextManager(components.contextManager);
	if (components.configProvider) config.setGlobalConfigProvider(components.configProvider);
	if (components.loggerProvider) logs.setGlobalLoggerProvider(components.loggerProvider);
	if (components.meterProvider) metrics.setGlobalMeterProvider(components.meterProvider);
	if (components.tracerProvider) trace.setGlobalTracerProvider(components.tracerProvider);
	if (components.propagator) propagation.setGlobalPropagator(components.propagator);
	registerInstrumentations({ instrumentations: opts.instrumentations?.flat() ?? [] });
	const shutdownFn = () => {
		const shutdowns = [];
		for (const provider of [
			components.loggerProvider,
			components.meterProvider,
			components.tracerProvider
		]) if (provider) shutdowns.push(() => provider.shutdown());
		return settleAll(shutdowns);
	};
	return { shutdown: shutdownFn };
}
/**
* Interpret configuration model and return SDK components.
*/
function createFromConfig(reg, config) {
	const components = {};
	try {
		components.contextManager = new AsyncLocalStorageContextManager();
		components.contextManager.enable();
		const resource = createResourceFromConfig(reg, config.resource);
		if (config.propagator) components.propagator = createPropagatorFromConfig(reg, config.propagator);
		components.configProvider = createConfigProvider(config);
		if (config.logger_provider) components.loggerProvider = createLoggerProviderFromConfig(reg, resource, config.logger_provider, config.attribute_limits);
		if (config.meter_provider) components.meterProvider = createMeterProviderFromConfig(reg, resource, config.meter_provider);
		if (config.tracer_provider) components.tracerProvider = createTracerProviderFromConfig(reg, resource, config.tracer_provider, config.attribute_limits);
		return components;
	} catch (createErr) {
		if (components.loggerProvider) components.loggerProvider.shutdown();
		if (components.meterProvider) components.meterProvider.shutdown();
		if (components.tracerProvider) components.tracerProvider.shutdown();
		throw createErr;
	}
}
export { NOOP_SDK, startNodeSDK, startNodeSdk };

//# sourceMappingURL=start.mjs.map