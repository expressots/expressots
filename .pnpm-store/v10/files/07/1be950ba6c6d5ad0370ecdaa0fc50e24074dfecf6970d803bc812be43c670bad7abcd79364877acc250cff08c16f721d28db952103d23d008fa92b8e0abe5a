let _opentelemetry_core = require("@opentelemetry/core");
// src/export/InMemoryLogRecordExporter.ts
/**
* This class can be used for testing purposes. It stores the exported LogRecords
* in a list in memory that can be retrieved using the `getFinishedLogRecords()`
* method.
*/
var InMemoryLogRecordExporter = class {
	_finishedLogRecords = [];
	/**
	* Indicates if the exporter has been "shutdown."
	* When false, exported log records will not be stored in-memory.
	*/
	_stopped = false;
	export(logs, resultCallback) {
		if (this._stopped) return resultCallback({
			code: _opentelemetry_core.ExportResultCode.FAILED,
			error: /* @__PURE__ */ new Error("Exporter has been stopped")
		});
		this._finishedLogRecords.push(...logs);
		resultCallback({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
	}
	async shutdown() {
		this._stopped = true;
		this.reset();
	}
	async forceFlush() {}
	getFinishedLogRecords() {
		return this._finishedLogRecords;
	}
	reset() {
		this._finishedLogRecords = [];
	}
};
exports.InMemoryLogRecordExporter = InMemoryLogRecordExporter;

//# sourceMappingURL=InMemoryLogRecordExporter.cjs.map