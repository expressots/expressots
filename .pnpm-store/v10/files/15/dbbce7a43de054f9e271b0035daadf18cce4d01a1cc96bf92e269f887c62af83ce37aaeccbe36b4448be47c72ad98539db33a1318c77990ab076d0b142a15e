const require_semconv = require("../semconv.cjs");
// src/export/LogRecordProcessorMetrics.ts
const componentCounter = /* @__PURE__ */ new Map();
var LogRecordProcessorMetrics = class {
	processedLogs;
	queueSize;
	queueSizeCallback;
	standardAttrs;
	droppedAttrs;
	constructor(componentType, meter, queueConfig) {
		const counter = componentCounter.get(componentType) ?? 0;
		componentCounter.set(componentType, counter + 1);
		this.standardAttrs = {
			[require_semconv.ATTR_OTEL_COMPONENT_TYPE]: componentType,
			[require_semconv.ATTR_OTEL_COMPONENT_NAME]: `${componentType}/${counter}`
		};
		this.droppedAttrs = {
			...this.standardAttrs,
			[require_semconv.ATTR_ERROR_TYPE]: "queue_full"
		};
		this.processedLogs = meter.createCounter(require_semconv.METRIC_OTEL_SDK_PROCESSOR_LOG_PROCESSED, {
			unit: "{log_record}",
			description: "The number of log records for which the processing has finished, either successful or failed."
		});
		if (queueConfig) {
			const { capacity, getQueueSize } = queueConfig;
			meter.createUpDownCounter(require_semconv.METRIC_OTEL_SDK_PROCESSOR_LOG_QUEUE_CAPACITY, {
				unit: "{log_record}",
				description: "The maximum number of log records the queue of a given instance of an SDK log processor can hold."
			}).add(capacity, this.standardAttrs);
			this.queueSize = meter.createObservableUpDownCounter(require_semconv.METRIC_OTEL_SDK_PROCESSOR_LOG_QUEUE_SIZE, {
				unit: "{log_record}",
				description: "The number of log records in the queue of a given instance of an SDK log processor."
			});
			this.queueSizeCallback = (result) => result.observe(getQueueSize(), this.standardAttrs);
			this.queueSize.addCallback(this.queueSizeCallback);
		}
	}
	dropLogs(count) {
		this.processedLogs.add(count, this.droppedAttrs);
	}
	finishLogs(count, error) {
		if (!error) {
			this.processedLogs.add(count, this.standardAttrs);
			return;
		}
		const attrs = {
			...this.standardAttrs,
			[require_semconv.ATTR_ERROR_TYPE]: error.name
		};
		this.processedLogs.add(count, attrs);
	}
	shutdown() {
		if (this.queueSize && this.queueSizeCallback) this.queueSize.removeCallback(this.queueSizeCallback);
	}
};
exports.LogRecordProcessorMetrics = LogRecordProcessorMetrics;

//# sourceMappingURL=LogRecordProcessorMetrics.cjs.map