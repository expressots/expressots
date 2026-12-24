let _opentelemetry_core = require("@opentelemetry/core");
const require_settleAll = require("./internal/settleAll.cjs");
// src/MultiLogRecordProcessor.ts
/**
* Implementation of the {@link LogRecordProcessor} that simply forwards all
* received events to a list of {@link LogRecordProcessor}s.
*/
var MultiLogRecordProcessor = class {
	processors;
	constructor(processors) {
		this.processors = processors;
	}
	async forceFlush(options) {
		const timeout = options?.timeoutMillis ?? 3e4;
		await require_settleAll.settleAll(this.processors.map((processor) => () => (0, _opentelemetry_core.callWithTimeout)(processor.forceFlush(), timeout)));
	}
	onEmit(logRecord, context) {
		this.processors.forEach((processors) => processors.onEmit(logRecord, context));
	}
	async shutdown() {
		await require_settleAll.settleAll(this.processors.map((processor) => () => processor.shutdown()));
	}
	enabled(options) {
		for (const processor of this.processors) if (!processor.enabled || processor.enabled(options)) return true;
		return false;
	}
};
exports.MultiLogRecordProcessor = MultiLogRecordProcessor;

//# sourceMappingURL=MultiLogRecordProcessor.cjs.map