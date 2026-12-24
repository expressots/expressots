let _opentelemetry_core = require("@opentelemetry/core");
const require_settleAll = require("./settleAll.cjs");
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
		return require_settleAll.settleAll(this._spanProcessors.map((spanProcessor) => () => spanProcessor.forceFlush())).catch((error) => {
			(0, _opentelemetry_core.globalErrorHandler)(error || /* @__PURE__ */ new Error("MultiSpanProcessor: forceFlush failed"));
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
		return require_settleAll.settleAll(this._spanProcessors.map((spanProcessor) => () => spanProcessor.shutdown()));
	}
};
exports.MultiSpanProcessor = MultiSpanProcessor;

//# sourceMappingURL=MultiSpanProcessor.cjs.map