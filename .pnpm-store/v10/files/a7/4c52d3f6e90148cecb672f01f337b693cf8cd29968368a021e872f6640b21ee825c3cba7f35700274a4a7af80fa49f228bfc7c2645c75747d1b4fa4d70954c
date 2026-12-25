import { logs, metrics, trace } from "@opentelemetry/api";
import { config } from "@opentelemetry/api-config";
import { disableInstrumentations, enableInstrumentations } from "./autoLoaderUtils.mjs";
// src/autoLoader.ts
/**
* It will register instrumentations and plugins
* @param options
* @return returns function to unload instrumentation and plugins that were
*   registered
*/
function registerInstrumentations(options) {
	const tracerProvider = options.tracerProvider || trace.getTracerProvider();
	const meterProvider = options.meterProvider || metrics.getMeterProvider();
	const loggerProvider = options.loggerProvider || logs.getLoggerProvider();
	const configProvider = options.configProvider || config.getConfigProvider();
	const instrumentations = options.instrumentations?.flat() ?? [];
	enableInstrumentations(instrumentations, tracerProvider, meterProvider, loggerProvider, configProvider);
	return () => {
		disableInstrumentations(instrumentations);
	};
}
export { registerInstrumentations };

//# sourceMappingURL=autoLoader.mjs.map