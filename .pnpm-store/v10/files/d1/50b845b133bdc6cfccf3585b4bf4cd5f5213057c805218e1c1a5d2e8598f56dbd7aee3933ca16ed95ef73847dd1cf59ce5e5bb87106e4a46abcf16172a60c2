let _opentelemetry_api = require("@opentelemetry/api");
const require_NoopLogRecordProcessor = require("../export/NoopLogRecordProcessor.cjs");
const require_MultiLogRecordProcessor = require("../MultiLogRecordProcessor.cjs");
const require_utils = require("./utils.cjs");
const require_LoggerMetrics = require("../LoggerMetrics.cjs");
const require_version = require("../version.cjs");
// src/internal/LoggerProviderSharedState.ts
const DEFAULT_LOGGER_CONFIG = {
	enabled: true,
	minimumSeverity: _opentelemetry_api.SeverityNumber.UNSPECIFIED,
	traceBased: false
};
/**
* Default LoggerConfigurator that returns the default config for all loggers
*/
const DEFAULT_LOGGER_CONFIGURATOR = () => ({ ...DEFAULT_LOGGER_CONFIG });
var LoggerProviderSharedState = class {
	loggers = /* @__PURE__ */ new Map();
	activeProcessor;
	registeredLogRecordProcessors = [];
	resource;
	logRecordLimits;
	processors;
	loggerMetrics;
	hasShutdown = false;
	_loggerConfigurator;
	_loggerConfigs = /* @__PURE__ */ new Map();
	constructor(resource, logRecordLimits, processors, loggerConfigurator, meterProvider) {
		this.resource = resource;
		this.logRecordLimits = logRecordLimits;
		this.processors = processors;
		if (processors.length > 0) {
			this.registeredLogRecordProcessors = processors;
			this.activeProcessor = new require_MultiLogRecordProcessor.MultiLogRecordProcessor(this.registeredLogRecordProcessors);
		} else this.activeProcessor = new require_NoopLogRecordProcessor.NoopLogRecordProcessor();
		this._loggerConfigurator = loggerConfigurator ?? DEFAULT_LOGGER_CONFIGURATOR;
		const meter = meterProvider ? meterProvider.getMeter("@opentelemetry/sdk-logs", require_version.VERSION) : (0, _opentelemetry_api.createNoopMeter)();
		this.loggerMetrics = new require_LoggerMetrics.LoggerMetrics(meter);
	}
	/**
	* Get the LoggerConfig for a given instrumentation scope.
	* Uses the LoggerConfigurator function to compute the config on first access
	* and caches the result.
	*
	* @experimental This feature is in development as per the OpenTelemetry specification.
	*/
	getLoggerConfig(instrumentationScope) {
		const key = require_utils.getInstrumentationScopeKey(instrumentationScope);
		let config = this._loggerConfigs.get(key);
		if (config) return config;
		config = this._loggerConfigurator(instrumentationScope);
		this._loggerConfigs.set(key, config);
		return config;
	}
};
exports.DEFAULT_LOGGER_CONFIGURATOR = DEFAULT_LOGGER_CONFIGURATOR;
exports.LoggerProviderSharedState = LoggerProviderSharedState;

//# sourceMappingURL=LoggerProviderSharedState.cjs.map