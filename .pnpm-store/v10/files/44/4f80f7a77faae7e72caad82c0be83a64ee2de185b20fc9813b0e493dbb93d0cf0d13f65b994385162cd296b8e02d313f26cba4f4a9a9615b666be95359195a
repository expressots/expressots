"use strict";
const require_version = require("./version.cjs");
const require_OpenTelemetryBunyanStream = require("./OpenTelemetryBunyanStream.cjs");
let util = require("util");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = {
	disableLogSending: false,
	disableLogCorrelation: false
};
var BunyanInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, {
			...DEFAULT_CONFIG,
			...config
		});
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("bunyan", [">=1.0.0 <2"], (module) => {
			const instrumentation = this;
			const Logger = module[Symbol.toStringTag] === "Module" ? module.default : module;
			this._wrap(Logger.prototype, "_emit", this._getPatchedEmit());
			function LoggerTraced(...args) {
				let inst;
				let retval = void 0;
				if (this instanceof LoggerTraced) {
					inst = this;
					Logger.apply(this, args);
				} else {
					inst = Logger(...args);
					retval = inst;
				}
				if (args[1] === void 0) instrumentation._addStream(inst);
				return retval;
			}
			(0, util.inherits)(LoggerTraced, Logger);
			const patchedExports = Object.assign(LoggerTraced, Logger);
			this._wrap(patchedExports, "createLogger", this._getPatchedCreateLogger());
			return patchedExports;
		})];
	}
	setConfig(config = {}) {
		super.setConfig({
			...DEFAULT_CONFIG,
			...config
		});
	}
	_getPatchedEmit() {
		return (original) => {
			const instrumentation = this;
			return function patchedEmit(...args) {
				const config = instrumentation.getConfig();
				if (!instrumentation.isEnabled() || config.disableLogCorrelation) return original.apply(this, args);
				const span = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
				if (!span) return original.apply(this, args);
				const spanContext = span.spanContext();
				if (!(0, _opentelemetry_api.isSpanContextValid)(spanContext)) return original.apply(this, args);
				const record = args[0];
				record["trace_id"] = spanContext.traceId;
				record["span_id"] = spanContext.spanId;
				record["trace_flags"] = `0${spanContext.traceFlags.toString(16)}`;
				instrumentation._callHook(span, record);
				return original.apply(this, args);
			};
		};
	}
	_getPatchedCreateLogger() {
		return (original) => {
			const instrumentation = this;
			return function patchedCreateLogger(...args) {
				const logger = original(...args);
				instrumentation._addStream(logger);
				return logger;
			};
		};
	}
	_addStream(logger) {
		const config = this.getConfig();
		if (!this.isEnabled() || config.disableLogSending) return;
		this._diag.debug("Adding OpenTelemetryBunyanStream to logger");
		let streamLevel = logger.level();
		if (config.logSeverity) streamLevel = bunyanLevelFromSeverity(config.logSeverity) || streamLevel;
		logger.addStream({
			type: "raw",
			stream: new require_OpenTelemetryBunyanStream.OpenTelemetryBunyanStream(),
			level: streamLevel
		});
	}
	_callHook(span, record) {
		const { logHook } = this.getConfig();
		if (typeof logHook !== "function") return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => logHook(span, record), (err) => {
			if (err) this._diag.error("error calling logHook", err);
		}, true);
	}
};
function bunyanLevelFromSeverity(severity) {
	if (severity >= _opentelemetry_api.SeverityNumber.FATAL) return "fatal";
	else if (severity >= _opentelemetry_api.SeverityNumber.ERROR) return "error";
	else if (severity >= _opentelemetry_api.SeverityNumber.WARN) return "warn";
	else if (severity >= _opentelemetry_api.SeverityNumber.INFO) return "info";
	else if (severity >= _opentelemetry_api.SeverityNumber.DEBUG) return "debug";
	else if (severity >= _opentelemetry_api.SeverityNumber.TRACE) return "trace";
}
exports.BunyanInstrumentation = BunyanInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map