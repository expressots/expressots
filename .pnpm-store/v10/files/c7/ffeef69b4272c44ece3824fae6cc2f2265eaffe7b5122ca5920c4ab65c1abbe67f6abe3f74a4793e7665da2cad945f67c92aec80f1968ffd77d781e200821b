const require_BatchSpanProcessorBase = require("../../../export/BatchSpanProcessorBase.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
// src/platform/browser/export/BatchSpanProcessor.ts
var BatchSpanProcessor = class extends require_BatchSpanProcessorBase.BatchSpanProcessorBase {
	_visibilityChangeListener;
	constructor(options) {
		super(options);
		this.onInit(options);
	}
	onInit(options) {
		if (options.disableAutoFlushOnDocumentHide !== true && typeof document !== "undefined") {
			this._visibilityChangeListener = () => {
				if (document.visibilityState === "hidden") this.forceFlush().catch((error) => {
					(0, _opentelemetry_core.globalErrorHandler)(error);
				});
			};
			document.addEventListener("visibilitychange", this._visibilityChangeListener);
		}
	}
	onShutdown() {
		if (typeof document !== "undefined") {
			if (this._visibilityChangeListener) document.removeEventListener("visibilitychange", this._visibilityChangeListener);
		}
	}
};
exports.BatchSpanProcessor = BatchSpanProcessor;

//# sourceMappingURL=BatchSpanProcessor.cjs.map