import { EventLoopUtilizationCollector } from "./metrics/eventLoopUtilizationCollector.mjs";
import { EventLoopDelayCollector } from "./metrics/eventLoopDelayCollector.mjs";
import { GCCollector } from "./metrics/gcCollector.mjs";
import { HeapSpacesSizeAndUsedCollector } from "./metrics/heapSpacesSizeAndUsedCollector.mjs";
import { EventLoopTimeCollector } from "./metrics/eventLoopTimeCollector.mjs";
import { ActiveResourcesCollector } from "./metrics/activeResourcesCollector.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { InstrumentationBase } from "@opentelemetry/instrumentation";
import { SeverityNumber } from "@opentelemetry/api";
import { hrTime } from "@opentelemetry/core";
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = {
	monitoringPrecision: 10,
	captureUncaughtException: false
};
var RuntimeNodeInstrumentation = class extends InstrumentationBase {
	_collectors = [];
	_loggerProvider;
	_onUncaughtExceptionHandler;
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, Object.assign({}, DEFAULT_CONFIG, config));
		this._collectors = [
			new EventLoopUtilizationCollector(this._config),
			new EventLoopTimeCollector(this._config),
			new EventLoopDelayCollector(this._config),
			new GCCollector(this._config),
			new HeapSpacesSizeAndUsedCollector(this._config),
			new ActiveResourcesCollector(this._config)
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
		this._emitExceptionLog(error, SeverityNumber.FATAL, "uncaughtException");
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
		const timestamp = hrTime();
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
export { RuntimeNodeInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map