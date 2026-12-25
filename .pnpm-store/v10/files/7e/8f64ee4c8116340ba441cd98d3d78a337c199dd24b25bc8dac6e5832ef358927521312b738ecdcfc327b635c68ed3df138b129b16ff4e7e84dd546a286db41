"use strict";
const require_eventLoopUtilizationCollector = require("./metrics/eventLoopUtilizationCollector.cjs");
const require_eventLoopDelayCollector = require("./metrics/eventLoopDelayCollector.cjs");
const require_gcCollector = require("./metrics/gcCollector.cjs");
const require_heapSpacesSizeAndUsedCollector = require("./metrics/heapSpacesSizeAndUsedCollector.cjs");
const require_eventLoopTimeCollector = require("./metrics/eventLoopTimeCollector.cjs");
const require_activeResourcesCollector = require("./metrics/activeResourcesCollector.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = {
	monitoringPrecision: 10,
	captureUncaughtException: false
};
var RuntimeNodeInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_collectors = [];
	_loggerProvider;
	_onUncaughtExceptionHandler;
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, Object.assign({}, DEFAULT_CONFIG, config));
		this._collectors = [
			new require_eventLoopUtilizationCollector.EventLoopUtilizationCollector(this._config),
			new require_eventLoopTimeCollector.EventLoopTimeCollector(this._config),
			new require_eventLoopDelayCollector.EventLoopDelayCollector(this._config),
			new require_gcCollector.GCCollector(this._config),
			new require_heapSpacesSizeAndUsedCollector.HeapSpacesSizeAndUsedCollector(this._config),
			new require_activeResourcesCollector.ActiveResourcesCollector(this._config)
		];
		if (this._config.enabled) {
			for (const collector of this._collectors) collector.enable();
			this._registerExceptionHandlers();
		}
	}
	_updateMetricInstruments() {
		if (!this._collectors) return;
		for (const collector of this._collectors) collector.updateMetricInstruments(this.meter);
	}
	init() {}
	enable() {
		super.enable();
		if (!this._collectors) return;
		for (const collector of this._collectors) collector.enable();
		this._registerExceptionHandlers();
	}
	disable() {
		super.disable();
		for (const collector of this._collectors) collector.disable();
		this._unregisterExceptionHandlers();
	}
	setLoggerProvider(loggerProvider) {
		super.setLoggerProvider(loggerProvider);
		this._loggerProvider = loggerProvider;
	}
	_registerExceptionHandlers() {
		if (this.getConfig().captureUncaughtException && !this._onUncaughtExceptionHandler) {
			this._onUncaughtExceptionHandler = this._handleUncaughtException.bind(this);
			process.on("uncaughtExceptionMonitor", this._onUncaughtExceptionHandler);
		}
	}
	_unregisterExceptionHandlers() {
		if (this._onUncaughtExceptionHandler) {
			process.removeListener("uncaughtExceptionMonitor", this._onUncaughtExceptionHandler);
			this._onUncaughtExceptionHandler = void 0;
		}
	}
	_handleUncaughtException(error, _origin) {
		this._emitExceptionLog(error, _opentelemetry_api.SeverityNumber.FATAL, "uncaughtException");
	}
	_emitExceptionLog(error, severityNumber, eventType) {
		if (!this.isEnabled()) return;
		const config = this.getConfig();
		let customAttributes = {};
		if (config.applyCustomExceptionAttributes) try {
			customAttributes = config.applyCustomExceptionAttributes(error, eventType) ?? {};
		} catch (err) {
			this._diag.error("applyCustomExceptionAttributes threw while handling an exception", err);
		}
		const timestamp = (0, _opentelemetry_core.hrTime)();
		const errorLog = {
			body: "exception",
			exception: error,
			severityNumber,
			attributes: customAttributes,
			timestamp,
			observedTimestamp: timestamp
		};
		this.logger.emit(errorLog);
		this._forceFlushLogs();
	}
	_forceFlushLogs() {
		const loggerProvider = this._loggerProvider;
		if (typeof loggerProvider?.forceFlush !== "function") return;
		try {
			loggerProvider.forceFlush().catch((err) => {
				this._diag.error("loggerProvider.forceFlush failed while handling an exception", err);
			});
		} catch (err) {
			this._diag.error("loggerProvider.forceFlush threw while handling an exception", err);
		}
	}
};
exports.RuntimeNodeInstrumentation = RuntimeNodeInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map