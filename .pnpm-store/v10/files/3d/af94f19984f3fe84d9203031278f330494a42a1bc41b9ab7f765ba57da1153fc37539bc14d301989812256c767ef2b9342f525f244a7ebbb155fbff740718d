const require_BatchLogRecordProcessorBase = require("../../../export/BatchLogRecordProcessorBase.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
// src/platform/browser/export/BatchLogRecordProcessor.ts
var BatchLogRecordProcessor = class extends require_BatchLogRecordProcessorBase.BatchLogRecordProcessorBase {
	_visibilityChangeListener;
	constructor(options) {
		super(options);
		this._onInit(options);
	}
	onShutdown() {
		if (typeof document === "undefined") return;
		if (this._visibilityChangeListener) document.removeEventListener("visibilitychange", this._visibilityChangeListener);
	}
	_onInit(options) {
		if (options.disableAutoFlushOnDocumentHide === true || typeof document === "undefined") return;
		this._visibilityChangeListener = () => {
			if (document.visibilityState === "hidden") this.forceFlush().catch((error) => {
				(0, _opentelemetry_core.globalErrorHandler)(error);
			});
		};
		document.addEventListener("visibilitychange", this._visibilityChangeListener);
	}
};
exports.BatchLogRecordProcessor = BatchLogRecordProcessor;

//# sourceMappingURL=BatchLogRecordProcessor.cjs.map