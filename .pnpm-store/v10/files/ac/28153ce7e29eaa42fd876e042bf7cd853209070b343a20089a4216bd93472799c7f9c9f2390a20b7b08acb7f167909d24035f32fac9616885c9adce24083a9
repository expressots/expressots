import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SeverityNumber, logs } from "@opentelemetry/api";
import { Writable } from "stream";
import { millisToHrTime } from "@opentelemetry/core";
import { ATTR_OTEL_EVENT_NAME } from "@opentelemetry/semantic-conventions";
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
	[DEFAULT_LEVELS.trace]: SeverityNumber.TRACE,
	[DEFAULT_LEVELS.debug]: SeverityNumber.DEBUG,
	[DEFAULT_LEVELS.info]: SeverityNumber.INFO,
	[DEFAULT_LEVELS.warn]: SeverityNumber.WARN,
	[DEFAULT_LEVELS.error]: SeverityNumber.ERROR,
	[DEFAULT_LEVELS.fatal]: SeverityNumber.FATAL
};
const EXTRA_SEV_NUMS = [
	SeverityNumber.TRACE2,
	SeverityNumber.TRACE3,
	SeverityNumber.TRACE4,
	SeverityNumber.DEBUG2,
	SeverityNumber.DEBUG3,
	SeverityNumber.DEBUG4,
	SeverityNumber.INFO2,
	SeverityNumber.INFO3,
	SeverityNumber.INFO4,
	SeverityNumber.WARN2,
	SeverityNumber.WARN3,
	SeverityNumber.WARN4,
	SeverityNumber.ERROR2,
	SeverityNumber.ERROR3,
	SeverityNumber.ERROR4,
	SeverityNumber.FATAL2,
	SeverityNumber.FATAL3,
	SeverityNumber.FATAL4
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
var OTelPinoStream = class extends Writable {
	constructor(options) {
		super({ decodeStrings: false });
		this._messageKey = options.messageKey;
		this._errorKey = options.errorKey;
		this._levels = options.levels;
		this._otelTimestampFromTime = options.otelTimestampFromTime;
		this._otelLogger = logs.getLogger(PACKAGE_NAME, PACKAGE_VERSION);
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
		const { time, [this._messageKey]: body, [this._errorKey]: exception, level, hostname, pid, trace_id, span_id, trace_flags, [ATTR_OTEL_EVENT_NAME]: eventName, ...attributes } = recObj;
		let timestamp = this._otelTimestampFromTime(time);
		if (isNaN(timestamp)) {
			attributes["time"] = time;
			timestamp = Date.now();
		}
		const timestampHrTime = millisToHrTime(timestamp);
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
export { OTelPinoStream, getTimeConverter };

//# sourceMappingURL=log-sending-utils.mjs.map