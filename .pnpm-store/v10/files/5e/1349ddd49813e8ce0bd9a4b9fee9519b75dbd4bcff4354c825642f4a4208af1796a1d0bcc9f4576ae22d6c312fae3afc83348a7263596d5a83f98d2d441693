import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { OpenTelemetryBunyanStream } from "./OpenTelemetryBunyanStream.mjs";
import { inherits } from "util";
import { SeverityNumber, context, isSpanContextValid, trace } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = {
	disableLogSending: false,
	disableLogCorrelation: false
};
var BunyanInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, {
			...DEFAULT_CONFIG,
			...config
		});
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("bunyan", [">=1.0.0 <2"], (module) => {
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
			inherits(LoggerTraced, Logger);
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
				const span = trace.getSpan(context.active());
				if (!span) return original.apply(this, args);
				const spanContext = span.spanContext();
				if (!isSpanContextValid(spanContext)) return original.apply(this, args);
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
			stream: new OpenTelemetryBunyanStream(),
			level: streamLevel
		});
	}
	_callHook(span, record) {
		const { logHook } = this.getConfig();
		if (typeof logHook !== "function") return;
		safeExecuteInTheMiddle(() => logHook(span, record), (err) => {
			if (err) this._diag.error("error calling logHook", err);
		}, true);
	}
};
function bunyanLevelFromSeverity(severity) {
	if (severity >= SeverityNumber.FATAL) return "fatal";
	else if (severity >= SeverityNumber.ERROR) return "error";
	else if (severity >= SeverityNumber.WARN) return "warn";
	else if (severity >= SeverityNumber.INFO) return "info";
	else if (severity >= SeverityNumber.DEBUG) return "debug";
	else if (severity >= SeverityNumber.TRACE) return "trace";
}
export { BunyanInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map