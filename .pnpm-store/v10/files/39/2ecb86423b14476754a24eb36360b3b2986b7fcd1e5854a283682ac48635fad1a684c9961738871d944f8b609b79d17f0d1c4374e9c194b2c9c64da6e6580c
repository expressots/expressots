import { BatchSpanProcessorBase } from "../../../export/BatchSpanProcessorBase.mjs";
import { globalErrorHandler } from "@opentelemetry/core";
// src/platform/browser/export/BatchSpanProcessor.ts
var BatchSpanProcessor = class extends BatchSpanProcessorBase {
	_visibilityChangeListener;
	constructor(options) {
		super(options);
		this.onInit(options);
	}
	onInit(options) {
		if (options.disableAutoFlushOnDocumentHide !== true && typeof document !== "undefined") {
			this._visibilityChangeListener = () => {
				if (document.visibilityState === "hidden") this.forceFlush().catch((error) => {
					globalErrorHandler(error);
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
export { BatchSpanProcessor };

//# sourceMappingURL=BatchSpanProcessor.mjs.map