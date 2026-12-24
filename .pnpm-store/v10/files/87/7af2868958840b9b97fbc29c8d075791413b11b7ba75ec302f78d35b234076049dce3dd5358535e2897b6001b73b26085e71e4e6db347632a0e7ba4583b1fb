"use strict";
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let stream = require("stream");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/log-sending-utils.ts
/** @knipignore */
const DEFAULT_LEVELS = {
	trace: 10,
	debug: 20,
	info: 30,
	warn: 40,
	error: 50,
	fatal: 60
};
const OTEL_SEV_NUM_FROM_PINO_LEVEL = {
	[DEFAULT_LEVELS.trace]: _opentelemetry_api.SeverityNumber.TRACE,
	[DEFAULT_LEVELS.debug]: _opentelemetry_api.SeverityNumber.DEBUG,
	[DEFAULT_LEVELS.info]: _opentelemetry_api.SeverityNumber.INFO,
	[DEFAULT_LEVELS.warn]: _opentelemetry_api.SeverityNumber.WARN,
	[DEFAULT_LEVELS.error]: _opentelemetry_api.SeverityNumber.ERROR,
	[DEFAULT_LEVELS.fatal]: _opentelemetry_api.SeverityNumber.FATAL
};
const EXTRA_SEV_NUMS = [
	_opentelemetry_api.SeverityNumber.TRACE2,
	_opentelemetry_api.SeverityNumber.TRACE3,
	_opentelemetry_api.SeverityNumber.TRACE4,
	_opentelemetry_api.SeverityNumber.DEBUG2,
	_opentelemetry_api.SeverityNumber.DEBUG3,
	_opentelemetry_api.SeverityNumber.DEBUG4,
	_opentelemetry_api.SeverityNumber.INFO2,
	_opentelemetry_api.SeverityNumber.INFO3,
	_opentelemetry_api.SeverityNumber.INFO4,
	_opentelemetry_api.SeverityNumber.WARN2,
	_opentelemetry_api.SeverityNumber.WARN3,
	_opentelemetry_api.SeverityNumber.WARN4,
	_opentelemetry_api.SeverityNumber.ERROR2,
	_opentelemetry_api.SeverityNumber.ERROR3,
	_opentelemetry_api.SeverityNumber.ERROR4,
	_opentelemetry_api.SeverityNumber.FATAL2,
	_opentelemetry_api.SeverityNumber.FATAL3,
	_opentelemetry_api.SeverityNumber.FATAL4
];
function severityNumberFromPinoLevel(lvl) {
	const sev = OTEL_SEV_NUM_FROM_PINO_LEVEL[lvl];
	if (sev !== void 0) return sev;
	const relativeLevelWeight = (lvl - 10) / 60;
	const otelSevIdx = Math.floor(relativeLevelWeight * EXTRA_SEV_NUMS.length);
	const cappedOTelIdx = Math.min(EXTRA_SEV_NUMS.length - 1, Math.max(0, otelSevIdx));
	return EXTRA_SEV_NUMS[cappedOTelIdx];
}
/**
* Return a function that knows how to convert the "time" field value on a
* Pino log record to an OTel LogRecord timestamp value.
*
* How to convert the serialized "time" on a Pino log record
* depends on the Logger's `Symbol(pino.time)` prop, configurable
* via https://getpino.io/#/docs/api?id=timestamp-boolean-function
*
* For example:
*    const logger = pino({timestamp: pino.stdTimeFunctions.isoTime})
* results in log record entries of the form:
*    ,"time":"2024-05-17T22:03:25.969Z"
* `otelTimestampFromTime` will be given the value of the "time" field:
*   "2024-05-17T22:03:25.969Z"
* which should be parsed to a number of milliseconds since the epoch.
*/
function getTimeConverter(pinoLogger, pinoMod) {
	const stdTimeFns = pinoMod.stdTimeFunctions;
	const loggerTimeFn = pinoLogger[pinoMod.symbols.timeSym];
	if (loggerTimeFn === stdTimeFns.epochTime) return (time) => time;
	else if (loggerTimeFn === stdTimeFns.unixTime) return (time) => time * 1e3;
	else if (loggerTimeFn === stdTimeFns.isoTime) return (time) => new Date(time).getTime();
	else if (loggerTimeFn === stdTimeFns.nullTime) return () => Date.now();
	else return () => NaN;
}
/**
* A Pino stream for sending records to the OpenTelemetry Logs API.
*
* - This stream emits an 'unknown' event on an unprocessable pino record.
*   The event arguments are: `logLine: string`, `err: string | Error`.
*/
var OTelPinoStream = class extends stream.Writable {
	constructor(options) {
		super({ decodeStrings: false });
		this._messageKey = options.messageKey;
		this._errorKey = options.errorKey;
		this._levels = options.levels;
		this._otelTimestampFromTime = options.otelTimestampFromTime;
		this._otelLogger = _opentelemetry_api.logs.getLogger(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION);
	}
	_write(s, _encoding, callback) {
		/* istanbul ignore if */
		if (!s) return;
		let recObj;
		try {
			recObj = JSON.parse(s);
		} catch (parseErr) {
			this.emit("unknown", s.toString(), parseErr);
			callback();
			return;
		}
		/* istanbul ignore if */
		if (recObj === null) {
			this.emit("unknown", s.toString(), "Null value ignored");
			callback();
			return;
		}
		/* istanbul ignore if */
		if (typeof recObj !== "object") recObj = { data: recObj };
		const { time, [this._messageKey]: body, [this._errorKey]: exception, level, hostname, pid, trace_id, span_id, trace_flags, [_opentelemetry_semantic_conventions.ATTR_OTEL_EVENT_NAME]: eventName, ...attributes } = recObj;
		let timestamp = this._otelTimestampFromTime(time);
		if (isNaN(timestamp)) {
			attributes["time"] = time;
			timestamp = Date.now();
		}
		const timestampHrTime = (0, _opentelemetry_core.millisToHrTime)(timestamp);
		const lastLevel = this.lastLevel;
		const normalizedEventName = typeof eventName === "string" ? eventName : void 0;
		const otelRec = {
			timestamp: timestampHrTime,
			observedTimestamp: timestampHrTime,
			severityNumber: severityNumberFromPinoLevel(lastLevel),
			severityText: this._levels.labels[lastLevel],
			body,
			attributes,
			exception: normalizeException(exception),
			...normalizedEventName !== void 0 ? { eventName: normalizedEventName } : {}
		};
		this._otelLogger.emit(otelRec);
		callback();
	}
};
function normalizeException(exception) {
	if (!exception || typeof exception !== "object" || Array.isArray(exception)) return exception;
	const exceptionObject = exception;
	if (typeof exceptionObject["type"] === "string" && typeof exceptionObject["name"] !== "string") exceptionObject["name"] = exceptionObject["type"];
	return exceptionObject;
}
exports.OTelPinoStream = OTelPinoStream;
exports.getTimeConverter = getTimeConverter;

//# sourceMappingURL=log-sending-utils.cjs.map