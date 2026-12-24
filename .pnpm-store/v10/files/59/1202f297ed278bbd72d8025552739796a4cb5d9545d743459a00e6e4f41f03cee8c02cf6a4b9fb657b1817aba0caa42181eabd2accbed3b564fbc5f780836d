import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SeverityNumber, logs } from "@opentelemetry/api";
import { ATTR_OTEL_EVENT_NAME } from "@opentelemetry/semantic-conventions";
// src/OpenTelemetryBunyanStream.ts
/** @knipignore */
const DEFAULT_INSTRUMENTATION_SCOPE_NAME = PACKAGE_NAME;
const DEFAULT_INSTRUMENTATION_SCOPE_VERSION = PACKAGE_VERSION;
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
	[TRACE]: SeverityNumber.TRACE,
	[DEBUG]: SeverityNumber.DEBUG,
	[INFO]: SeverityNumber.INFO,
	[WARN]: SeverityNumber.WARN,
	[ERROR]: SeverityNumber.ERROR,
	[FATAL]: SeverityNumber.FATAL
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
		this._otelLogger = logs.getLogger(DEFAULT_INSTRUMENTATION_SCOPE_NAME, DEFAULT_INSTRUMENTATION_SCOPE_VERSION);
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
		const { time, level, msg, err, v, hostname, pid, trace_id, span_id, trace_flags, [ATTR_OTEL_EVENT_NAME]: eventName, ...fields } = rec;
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
export { OpenTelemetryBunyanStream };

//# sourceMappingURL=OpenTelemetryBunyanStream.mjs.map