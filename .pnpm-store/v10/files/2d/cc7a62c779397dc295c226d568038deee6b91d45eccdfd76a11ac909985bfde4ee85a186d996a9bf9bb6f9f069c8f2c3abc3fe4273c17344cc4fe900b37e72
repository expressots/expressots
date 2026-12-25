let _opentelemetry_core = require("@opentelemetry/core");
// src/export/ConsoleLogRecordExporter.ts
/**
* This is implementation of {@link LogRecordExporter} that prints LogRecords to the
* console. This class can be used for diagnostic purposes.
*
* NOTE: This {@link LogRecordExporter} is intended for diagnostics use only, output rendered to the console may change at any time.
*/
var ConsoleLogRecordExporter = class {
	/**
	* Export logs.
	* @param logs
	* @param resultCallback
	*/
	export(logs, resultCallback) {
		this._sendLogRecords(logs, resultCallback);
	}
	/**
	* ForceFlush the exporter.
	* No-op for {@link ConsoleLogRecordExporter}
	*/
	async forceFlush() {}
	/**
	* Shutdown the exporter.
	*/
	async shutdown() {}
	/**
	* converts logRecord info into more readable format
	* @param logRecord
	*/
	_exportInfo(logRecord) {
		return {
			resource: { attributes: logRecord.resource.attributes },
			instrumentationScope: logRecord.instrumentationScope,
			timestamp: (0, _opentelemetry_core.hrTimeToMicroseconds)(logRecord.hrTime),
			traceId: logRecord.spanContext?.traceId,
			spanId: logRecord.spanContext?.spanId,
			traceFlags: logRecord.spanContext?.traceFlags,
			severityText: logRecord.severityText,
			severityNumber: logRecord.severityNumber,
			eventName: logRecord.eventName,
			body: logRecord.body,
			attributes: logRecord.attributes
		};
	}
	/**
	* Showing logs  in console
	* @param logRecords
	* @param done
	*/
	_sendLogRecords(logRecords, done) {
		for (const logRecord of logRecords) console.dir(this._exportInfo(logRecord), { depth: 3 });
		done?.({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
	}
};
exports.ConsoleLogRecordExporter = ConsoleLogRecordExporter;

//# sourceMappingURL=ConsoleLogRecordExporter.cjs.map