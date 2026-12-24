import { BatchLogRecordProcessorBase } from "../../../export/BatchLogRecordProcessorBase.mjs";
import { globalErrorHandler } from "@opentelemetry/core";
// src/platform/browser/export/BatchLogRecordProcessor.ts
var BatchLogRecordProcessor = class extends BatchLogRecordProcessorBase {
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
				globalErrorHandler(error);
			});
		};
		document.addEventListener("visibilitychange", this._visibilityChangeListener);
	}
};
export { BatchLogRecordProcessor };

//# sourceMappingURL=BatchLogRecordProcessor.mjs.map