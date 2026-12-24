"use strict";
const require_version = require("./version.cjs");
const require_otel_levels = require("./otel-levels.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
const winston3Versions = [">=3 <4"];
const winstonPre3Versions = [">=1 <3"];
const OTEL_CONTEXT_SYMBOL = Symbol.for("opentelemetry.js.contrib.winston.context");
var WinstonInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("winston", winston3Versions, (moduleExports) => moduleExports, () => {}, [new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("winston/lib/winston/logger.js", winston3Versions, (logger) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(logger.prototype["write"])) this._unwrap(logger.prototype, "write");
			this._wrap(logger.prototype, "write", this._getPatchedWrite());
			if ((0, _opentelemetry_instrumentation.isWrapped)(logger.prototype["configure"])) this._unwrap(logger.prototype, "configure");
			this._wrap(logger.prototype, "configure", this._getPatchedConfigure());
			return logger;
		}, (logger) => {
			if (logger === void 0) return;
			this._unwrap(logger.prototype, "write");
			this._unwrap(logger.prototype, "configure");
		})]), new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("winston", winstonPre3Versions, (moduleExports) => moduleExports, () => {}, [new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("winston/lib/winston/logger.js", winstonPre3Versions, (fileExports) => {
			const proto = fileExports.Logger.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(proto.log)) this._unwrap(proto, "log");
			this._wrap(proto, "log", this._getPatchedLog());
			return fileExports;
		}, (fileExports) => {
			if (fileExports === void 0) return;
			this._unwrap(fileExports.Logger.prototype, "log");
		})])];
	}
	_callHook(span, record) {
		const { logHook } = this.getConfig();
		if (!logHook) return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => logHook(span, record), (err) => {
			if (err) this._diag.error("error calling logHook", err);
		}, true);
	}
	_getPatchedWrite() {
		return (original) => {
			const instrumentation = this;
			return function patchedWrite(...args) {
				const record = args[0];
				record[OTEL_CONTEXT_SYMBOL] = _opentelemetry_api.context.active();
				instrumentation._handleLogCorrelation(record);
				return original.apply(this, args);
			};
		};
	}
	_getPatchedLog() {
		return (original) => {
			const instrumentation = this;
			return function patchedLog(...args) {
				const record = {};
				instrumentation._handleLogCorrelation(record);
				let isDataInjected = false;
				for (let i = args.length - 1; i >= 0; i--) if (typeof args[i] === "object") {
					args[i] = Object.assign(args[i], record);
					isDataInjected = true;
					break;
				}
				if (!isDataInjected) {
					const insertAt = typeof args[args.length - 1] === "function" ? args.length - 1 : args.length;
					args.splice(insertAt, 0, record);
				}
				return original.apply(this, args);
			};
		};
	}
	_getPatchedConfigure() {
		return (original) => {
			const instrumentation = this;
			return function patchedConfigure(...args) {
				const config = instrumentation.getConfig();
				if (!config.disableLogSending) {
					if (args && args.length > 0) try {
						const { OpenTelemetryTransportV3 } = require("@opentelemetry/winston-transport");
						const originalTransports = args[0].transports;
						let newTransports = Array.isArray(originalTransports) ? originalTransports : [];
						const transportOptions = {};
						if (config.severityMapping) transportOptions.severityMapping = config.severityMapping;
						if (config.logSeverity != null) {
							transportOptions.logSeverity = config.logSeverity;
							transportOptions.level = (!config.severityMapping ? instrumentation._winstonLevelFromSeverity(config.logSeverity, args[0].levels) : void 0) ?? instrumentation._getPermissiveLevel(args[0].levels);
						}
						const openTelemetryTransport = new OpenTelemetryTransportV3(transportOptions);
						if (originalTransports && !Array.isArray(originalTransports)) newTransports = [originalTransports];
						newTransports.push(openTelemetryTransport);
						args[0].transports = newTransports;
					} catch (err) {
						instrumentation._diag.warn("@opentelemetry/winston-transport is not available, log records will not be automatically sent.");
					}
				}
				return original.apply(this, args);
			};
		};
	}
	_handleLogCorrelation(record) {
		if (!this.getConfig().disableLogCorrelation) {
			const span = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
			if (span) {
				const spanContext = span.spanContext();
				if ((0, _opentelemetry_api.isSpanContextValid)(spanContext)) {
					const fields = {
						trace_id: spanContext.traceId,
						span_id: spanContext.spanId,
						trace_flags: `0${spanContext.traceFlags.toString(16)}`
					};
					const enhancedRecord = Object.assign(record, fields);
					this._callHook(span, enhancedRecord);
					return enhancedRecord;
				}
			}
		}
		return record;
	}
	_winstonLevelFromSeverity(severity, winstonLevels) {
		if (winstonLevels) {
			if (isOtelLevels(winstonLevels)) {
				if (severity >= _opentelemetry_api.SeverityNumber.FATAL) return "fatal";
				else if (severity > _opentelemetry_api.SeverityNumber.ERROR) return "fatal";
				else if (severity >= _opentelemetry_api.SeverityNumber.ERROR) return "error";
				else if (severity > _opentelemetry_api.SeverityNumber.WARN) return "error";
				else if (severity >= _opentelemetry_api.SeverityNumber.WARN) return "warn";
				else if (severity > _opentelemetry_api.SeverityNumber.INFO) return "warn";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO) return "info";
				else if (severity > _opentelemetry_api.SeverityNumber.DEBUG) return "info";
				else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG) return "debug";
				else if (severity > _opentelemetry_api.SeverityNumber.TRACE) return "debug";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE) return "trace";
			} else if (isNpmLevels(winstonLevels)) {
				if (severity >= _opentelemetry_api.SeverityNumber.ERROR) return "error";
				else if (severity >= _opentelemetry_api.SeverityNumber.WARN) return "warn";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO) return "info";
				else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG3) return "http";
				else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG2) return "verbose";
				else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG) return "debug";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE) return "silly";
			} else if (isCliLevels(winstonLevels)) {
				if (severity >= _opentelemetry_api.SeverityNumber.ERROR) return "error";
				else if (severity >= _opentelemetry_api.SeverityNumber.WARN) return "warn";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO3) return "help";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO2) return "data";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO) return "info";
				else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG) return "debug";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE4) return "prompt";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE3) return "verbose";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE2) return "input";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE) return "silly";
			} else if (isSyslogLevels(winstonLevels)) {
				if (severity >= _opentelemetry_api.SeverityNumber.FATAL2) return "emerg";
				else if (severity >= _opentelemetry_api.SeverityNumber.FATAL) return "alert";
				else if (severity >= _opentelemetry_api.SeverityNumber.ERROR2) return "crit";
				else if (severity >= _opentelemetry_api.SeverityNumber.ERROR) return "error";
				else if (severity >= _opentelemetry_api.SeverityNumber.WARN) return "warning";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO2) return "notice";
				else if (severity >= _opentelemetry_api.SeverityNumber.INFO) return "info";
				else if (severity >= _opentelemetry_api.SeverityNumber.TRACE) return "debug";
			}
			this._diag.warn("failed to configure severity with existing winston levels");
		}
		function isOtelLevels(arg) {
			if (!arg || typeof arg !== "object") return false;
			const keys = Object.keys(arg);
			if (keys.length !== 6) return false;
			return keys.every((key) => arg[key] === require_otel_levels.otelLogLevels[key]);
		}
		function isCliLevels(arg) {
			return arg && arg.error !== void 0 && arg.warn && arg.help && arg.data && arg.info && arg.debug && arg.prompt && arg.verbose && arg.input && arg.silly;
		}
		function isNpmLevels(arg) {
			return arg && arg.error !== void 0 && arg.warn && arg.info && arg.http && arg.verbose && arg.debug && arg.silly;
		}
		function isSyslogLevels(arg) {
			return arg && arg.emerg !== void 0 && arg.alert && arg.crit && arg.error && arg.warning && arg.notice && arg.info && arg.debug;
		}
	}
	_getPermissiveLevel(winstonLevels) {
		if (!winstonLevels) return "silly";
		let maxPriority = -1e400;
		let permissiveLevel;
		for (const [levelName, levelPriority] of Object.entries(winstonLevels)) if (typeof levelPriority === "number" && levelPriority > maxPriority) {
			maxPriority = levelPriority;
			permissiveLevel = levelName;
		}
		return permissiveLevel;
	}
};
exports.WinstonInstrumentation = WinstonInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map