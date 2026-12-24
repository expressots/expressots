let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_core = require("@opentelemetry/core");
const require_Logger = require("./Logger.cjs");
const require_LoggerProviderSharedState = require("./internal/LoggerProviderSharedState.cjs");
const require_utils = require("./internal/utils.cjs");
// src/LoggerProvider.ts
const DEFAULT_LOGGER_NAME = "unknown";
var LoggerProvider = class {
	_shutdownOnce;
	_sharedState;
	constructor(config = {}) {
		const mergedConfig = {
			resource: config.resource ?? (0, _opentelemetry_resources.defaultResource)(),
			logRecordLimits: {
				attributeCountLimit: config.logRecordLimits?.attributeCountLimit ?? 128,
				attributeValueLengthLimit: config.logRecordLimits?.attributeValueLengthLimit ?? 1e400
			},
			loggerConfigurator: config.loggerConfigurator ?? require_LoggerProviderSharedState.DEFAULT_LOGGER_CONFIGURATOR,
			processors: config.processors ?? [],
			meterProvider: config.meterProvider
		};
		this._sharedState = new require_LoggerProviderSharedState.LoggerProviderSharedState(mergedConfig.resource, mergedConfig.logRecordLimits, mergedConfig.processors, mergedConfig.loggerConfigurator, mergedConfig.meterProvider);
		this._shutdownOnce = new _opentelemetry_core.BindOnceFuture(this._shutdown, this);
	}
	/**
	* Get a logger with the configuration of the LoggerProvider.
	*/
	getLogger(name, version, options) {
		if (this._shutdownOnce.isCalled) {
			_opentelemetry_api.diag.warn("A shutdown LoggerProvider cannot provide a Logger");
			return (0, _opentelemetry_api.createNoopLogger)();
		}
		if (!name) _opentelemetry_api.diag.warn("Logger requested without instrumentation scope name.");
		const instrumentationScope = {
			name: name || "unknown",
			version,
			schemaUrl: options?.schemaUrl,
			...(0, _opentelemetry_core.cleanSimpleAttributes)(options?.attributes, this._sharedState.logRecordLimits)
		};
		const key = require_utils.getInstrumentationScopeKey(instrumentationScope);
		if (!this._sharedState.loggers.has(key)) this._sharedState.loggers.set(key, new require_Logger.Logger(instrumentationScope, this._sharedState));
		return this._sharedState.loggers.get(key);
	}
	/**
	* Notifies all registered LogRecordProcessor to flush any buffered data.
	*
	* Returns a promise which is resolved when all flushes are complete.
	*/
	forceFlush(options) {
		if (this._shutdownOnce.isCalled) {
			_opentelemetry_api.diag.warn("invalid attempt to force flush after LoggerProvider shutdown");
			return this._shutdownOnce.promise;
		}
		return this._sharedState.activeProcessor.forceFlush(options);
	}
	/**
	* Flush all buffered data and shut down the LoggerProvider and all registered
	* LogRecordProcessor.
	*
	* Returns a promise which is resolved when all flushes are complete.
	*/
	shutdown() {
		if (this._shutdownOnce.isCalled) {
			_opentelemetry_api.diag.warn("shutdown may only be called once per LoggerProvider");
			return this._shutdownOnce.promise;
		}
		return this._shutdownOnce.call();
	}
	_shutdown() {
		this._sharedState.hasShutdown = true;
		return this._sharedState.activeProcessor.shutdown();
	}
};
exports.DEFAULT_LOGGER_NAME = DEFAULT_LOGGER_NAME;
exports.LoggerProvider = LoggerProvider;

//# sourceMappingURL=LoggerProvider.cjs.map