"use strict";
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/OpenTelemetryBunyanStream.ts
/** @knipignore */
const DEFAULT_INSTRUMENTATION_SCOPE_NAME = require_version.PACKAGE_NAME;
const DEFAULT_INSTRUMENTATION_SCOPE_VERSION = require_version.PACKAGE_VERSION;
const TRACE = 10;
const DEBUG = 20;
const INFO = 30;
const WARN = 40;
const ERROR = 50;
const FATAL = 60;
const levelFromName = {
	trace: TRACE,
	debug: DEBUG,
	info: INFO,
	warn: WARN,
	error: ERROR,
	fatal: FATAL
};
const nameFromLevel = {};
Object.keys(levelFromName).forEach(function(name) {
	nameFromLevel[levelFromName[name]] = name;
});
const OTEL_SEV_NUM_FROM_BUNYAN_LEVEL = {
	[TRACE]: _opentelemetry_api.SeverityNumber.TRACE,
	[DEBUG]: _opentelemetry_api.SeverityNumber.DEBUG,
	[INFO]: _opentelemetry_api.SeverityNumber.INFO,
	[WARN]: _opentelemetry_api.SeverityNumber.WARN,
	[ERROR]: _opentelemetry_api.SeverityNumber.ERROR,
	[FATAL]: _opentelemetry_api.SeverityNumber.FATAL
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
function severityNumberFromBunyanLevel(lvl) {
	const sev = OTEL_SEV_NUM_FROM_BUNYAN_LEVEL[lvl];
	if (sev !== void 0) return sev;
	const relativeLevelWeight = (lvl - 10) / 60;
	const otelSevIdx = Math.floor(relativeLevelWeight * EXTRA_SEV_NUMS.length);
	const cappedOTelIdx = Math.min(EXTRA_SEV_NUMS.length - 1, Math.max(0, otelSevIdx));
	return EXTRA_SEV_NUMS[cappedOTelIdx];
}
/**
* A Bunyan stream for sending log records to the OpenTelemetry Logs SDK.
*/
var OpenTelemetryBunyanStream = class {
	_otelLogger;
	constructor() {
		this._otelLogger = _opentelemetry_api.logs.getLogger(DEFAULT_INSTRUMENTATION_SCOPE_NAME, DEFAULT_INSTRUMENTATION_SCOPE_VERSION);
	}
	/**
	* Convert from https://github.com/trentm/node-bunyan#log-record-fields
	* to https://opentelemetry.io/docs/specs/otel/logs/data-model/
	*
	* Dev Notes:
	* - We drop the Bunyan 'v' field. It is meant to indicate the format
	*   of the Bunyan log record. FWIW, it has always been `0`.
	* - The standard Bunyan `hostname` and `pid` fields are removed because they
	*   are redundant with the OpenTelemetry `host.name` and `process.pid`
	*   Resource attributes, respectively. This code cannot change the
	*   LoggerProvider's `resource`, so getting the OpenTelemetry equivalents
	*   depends on the user using relevant OpenTelemetry resource detectors.
	*   "examples/bunyan/telemetry.js" shows using HostDetector and
	*   ProcessDetector for this.
	* - The Bunyan `name` field *could* naturally map to OpenTelemetry's
	*   `service.name` resource attribute. However, that is debatable, as some
	*   users might use `name` more like a log4j logger name.
	* - Strip the `trace_id` et al fields that may have been added by the
	*   the _emit wrapper.
	*/
	write(rec) {
		const { time, level, msg, err, v, hostname, pid, trace_id, span_id, trace_flags, [_opentelemetry_semantic_conventions.ATTR_OTEL_EVENT_NAME]: eventName, ...fields } = rec;
		let timestamp = void 0;
		if (typeof time.getTime === "function") timestamp = time.getTime();
		else fields.time = time;
		const normalizedEventName = typeof eventName === "string" ? eventName : void 0;
		const otelRec = {
			timestamp,
			observedTimestamp: timestamp,
			severityNumber: severityNumberFromBunyanLevel(level),
			severityText: nameFromLevel[level],
			body: msg,
			attributes: fields,
			...normalizedEventName !== void 0 ? { eventName: normalizedEventName } : {}
		};
		if (err !== void 0) otelRec.exception = err;
		this._otelLogger.emit(otelRec);
	}
};
exports.OpenTelemetryBunyanStream = OpenTelemetryBunyanStream;

//# sourceMappingURL=OpenTelemetryBunyanStream.cjs.map