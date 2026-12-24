"use strict";
const require_version = require("./version.cjs");
const require_log_sending_utils = require("./log-sending-utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
const pinoVersions = [">=5.14.0 <11"];
const DEFAULT_LOG_KEYS = {
	traceId: "trace_id",
	spanId: "span_id",
	traceFlags: "trace_flags"
};
var PinoInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("pino", pinoVersions, (module) => {
			const isESM = module[Symbol.toStringTag] === "Module";
			const moduleExports = isESM ? module.default : module;
			const instrumentation = this;
			const patchedPino = Object.assign((...args) => {
				const config = instrumentation.getConfig();
				const isEnabled = instrumentation.isEnabled();
				const logger = moduleExports(...args);
				const otelMixin = instrumentation._getMixinFunction();
				const mixinSym = moduleExports.symbols.mixinSym;
				const origMixin = logger[mixinSym];
				if (origMixin === void 0) logger[mixinSym] = otelMixin;
				else logger[mixinSym] = (ctx, level, ...rest) => {
					return Object.assign(otelMixin(ctx, level), origMixin(ctx, level, ...rest));
				};
				if (isEnabled && !config.disableLogSending && typeof moduleExports.multistream === "function") {
					const otelTimestampFromTime = require_log_sending_utils.getTimeConverter(logger, moduleExports);
					const otelStream = new require_log_sending_utils.OTelPinoStream({
						messageKey: logger[moduleExports.symbols.messageKeySym],
						errorKey: logger[moduleExports.symbols.errorKeySym],
						levels: logger.levels,
						otelTimestampFromTime
					});
					otelStream[Symbol.for("pino.metadata")] = true;
					otelStream.once("unknown", (line, err) => {
						instrumentation._diag.warn("could not send pino log line (will only log first occurrence)", {
							line,
							err
						});
					});
					const origStream = logger[moduleExports.symbols.streamSym];
					logger[moduleExports.symbols.streamSym] = moduleExports.multistream([{
						level: 0,
						stream: origStream
					}, {
						level: 0,
						stream: otelStream
					}], { levels: logger.levels.values });
				}
				return logger;
			}, moduleExports);
			if (typeof patchedPino.pino === "function") patchedPino.pino = patchedPino;
			if (typeof patchedPino.default === "function") patchedPino.default = patchedPino;
			/* istanbul ignore if */
			if (isESM) {
				if (module.pino) module.pino = patchedPino;
				module.default = patchedPino;
			}
			return patchedPino;
		})];
	}
	_callHook(span, record, level) {
		const { logHook } = this.getConfig();
		if (!logHook) return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => logHook(span, record, level), (err) => {
			if (err) _opentelemetry_api.diag.error("pino instrumentation: error calling logHook", err);
		}, true);
	}
	_getMixinFunction() {
		const instrumentation = this;
		return function otelMixin(_context, level) {
			if (!instrumentation.isEnabled() || instrumentation.getConfig().disableLogCorrelation) return {};
			const span = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
			if (!span) return {};
			const spanContext = span.spanContext();
			if (!(0, _opentelemetry_api.isSpanContextValid)(spanContext)) return {};
			const logKeys = instrumentation.getConfig().logKeys ?? DEFAULT_LOG_KEYS;
			const record = {
				[logKeys.traceId]: spanContext.traceId,
				[logKeys.spanId]: spanContext.spanId,
				[logKeys.traceFlags]: `0${spanContext.traceFlags.toString(16)}`
			};
			instrumentation._callHook(span, record, level);
			return record;
		};
	}
};
exports.PinoInstrumentation = PinoInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map