import { globalErrorHandler } from "@opentelemetry/core";
import { settleAll } from "./settleAll.mjs";
// src/MultiSpanProcessor.ts
/**
* Implementation of the {@link SpanProcessor} that simply forwards all
* received events to a list of {@link SpanProcessor}s.
*/
var MultiSpanProcessor = class {
	_spanProcessors;
	constructor(spanProcessors) {
		this._spanProcessors = spanProcessors;
	}
	forceFlush() {
		return settleAll(this._spanProcessors.map((spanProcessor) => () => spanProcessor.forceFlush())).catch((error) => {
			globalErrorHandler(error || /* @__PURE__ */ new Error("MultiSpanProcessor: forceFlush failed"));
		});
	}
	onStart(span, context) {
		for (const spanProcessor of this._spanProcessors) spanProcessor.onStart(span, context);
	}
	onEnding(span) {
		for (const spanProcessor of this._spanProcessors) if (spanProcessor.onEnding) spanProcessor.onEnding(span);
	}
	onEnd(span) {
		for (const spanProcessor of this._spanProcessors) spanProcessor.onEnd(span);
	}
	shutdown() {
		return settleAll(this._spanProcessors.map((spanProcessor) => () => spanProcessor.shutdown()));
	}
};
export { MultiSpanProcessor };

//# sourceMappingURL=MultiSpanProcessor.mjs.map