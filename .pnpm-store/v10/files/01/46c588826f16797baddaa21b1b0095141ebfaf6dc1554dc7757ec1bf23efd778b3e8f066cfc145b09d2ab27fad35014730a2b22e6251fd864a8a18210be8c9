import { callWithTimeout } from "@opentelemetry/core";
import { settleAll } from "./internal/settleAll.mjs";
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
		await settleAll(this.processors.map((processor) => () => callWithTimeout(processor.forceFlush(), timeout)));
	}
	onEmit(logRecord, context) {
		this.processors.forEach((processors) => processors.onEmit(logRecord, context));
	}
	async shutdown() {
		await settleAll(this.processors.map((processor) => () => processor.shutdown()));
	}
	enabled(options) {
		for (const processor of this.processors) if (!processor.enabled || processor.enabled(options)) return true;
		return false;
	}
};
export { MultiLogRecordProcessor };

//# sourceMappingURL=MultiLogRecordProcessor.mjs.map