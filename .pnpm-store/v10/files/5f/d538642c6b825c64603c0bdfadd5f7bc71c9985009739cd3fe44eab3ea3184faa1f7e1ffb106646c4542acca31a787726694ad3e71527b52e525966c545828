import { createNoopMeter } from "@opentelemetry/api";
import { BindOnceFuture, ExportResultCode, globalErrorHandler, internal } from "@opentelemetry/core";
import { OTEL_COMPONENT_TYPE_VALUE_SIMPLE_LOG_PROCESSOR } from "../semconv.mjs";
import { LogRecordProcessorMetrics } from "./LogRecordProcessorMetrics.mjs";
// src/export/SimpleLogRecordProcessor.ts
/**
* An implementation of the {@link LogRecordProcessor} interface that exports
* each {@link LogRecord} as it is emitted.
*
* NOTE: This {@link LogRecordProcessor} exports every {@link LogRecord}
* individually instead of batching them together, which can cause significant
* performance overhead with most exporters. For production use, please consider
* using the {@link BatchLogRecordProcessor} instead.
*/
var SimpleLogRecordProcessor = class {
	_exporter;
	_metrics;
	_shutdownOnce;
	_unresolvedExports;
	constructor(options) {
		this._exporter = options.exporter;
		this._shutdownOnce = new BindOnceFuture(this._shutdown, this);
		this._unresolvedExports = /* @__PURE__ */ new Set();
		const meter = options?.selfObsMeterProvider ? options.selfObsMeterProvider.getMeter("@opentelemetry/sdk-logs") : createNoopMeter();
		this._metrics = new LogRecordProcessorMetrics(OTEL_COMPONENT_TYPE_VALUE_SIMPLE_LOG_PROCESSOR, meter);
	}
	onEmit(logRecord, _context) {
		if (this._shutdownOnce.isCalled) return;
		const doExport = () => internal._export(this._exporter, [logRecord]).then((result) => {
			this._metrics.finishLogs(1, result.error);
			if (result.code !== ExportResultCode.SUCCESS) globalErrorHandler(result.error ?? /* @__PURE__ */ new Error(`SimpleLogRecordProcessor: log record export failed (status ${result})`));
		}).catch(globalErrorHandler);
		if (logRecord.resource.asyncAttributesPending) {
			const exportPromise = logRecord.resource.waitForAsyncAttributes?.().then(() => {
				this._unresolvedExports.delete(exportPromise);
				return doExport();
			}, globalErrorHandler);
			if (exportPromise != null) this._unresolvedExports.add(exportPromise);
		} else doExport();
	}
	async forceFlush() {
		await Promise.all(Array.from(this._unresolvedExports));
	}
	shutdown() {
		return this._shutdownOnce.call();
	}
	_shutdown() {
		this._metrics.shutdown();
		return this._exporter.shutdown();
	}
};
export { SimpleLogRecordProcessor };

//# sourceMappingURL=SimpleLogRecordProcessor.mjs.map