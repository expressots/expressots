"use strict";
const require_internal_types = require("./internal-types.cjs");
const require_propagator = require("./propagator.cjs");
const require_semconv = require("./semconv.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
function prepareCounter(meter, value, attributes) {
	return (errorType) => {
		meter.add(value, {
			...attributes,
			...errorType ? { [_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE]: errorType } : {}
		});
	};
}
function prepareDurationHistogram(meter, value, attributes) {
	return (errorType) => {
		meter.record((Date.now() - value) / 1e3, {
			...attributes,
			...errorType ? { [_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE]: errorType } : {}
		});
	};
}
const HISTOGRAM_BUCKET_BOUNDARIES = [
	.005,
	.01,
	.025,
	.05,
	.075,
	.1,
	.25,
	.5,
	.75,
	1,
	2.5,
	5,
	7.5,
	10
];
const _clusterWeakMap = /* @__PURE__ */ new WeakMap();
function _readClusterId(client) {
	if (client === null || client === void 0) return void 0;
	const cluster = _clusterWeakMap.get(client);
	try {
		const clusterId = cluster?.brokerPool?.metadata?.clusterId;
		return typeof clusterId === "string" && clusterId !== "" ? clusterId : void 0;
	} catch {
		return;
	}
}
var KafkaJsInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	_updateMetricInstruments() {
		this._clientDuration = this.meter.createHistogram(require_semconv.METRIC_MESSAGING_CLIENT_OPERATION_DURATION, { advice: { explicitBucketBoundaries: HISTOGRAM_BUCKET_BOUNDARIES } });
		this._sentMessages = this.meter.createCounter(require_semconv.METRIC_MESSAGING_CLIENT_SENT_MESSAGES);
		this._consumedMessages = this.meter.createCounter(require_semconv.METRIC_MESSAGING_CLIENT_CONSUMED_MESSAGES);
		this._processDuration = this.meter.createHistogram(require_semconv.METRIC_MESSAGING_PROCESS_DURATION, { advice: { explicitBucketBoundaries: HISTOGRAM_BUCKET_BOUNDARIES } });
	}
	init() {
		const unpatch = (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Kafka?.prototype.producer)) this._unwrap(moduleExports.Kafka.prototype, "producer");
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Kafka?.prototype.consumer)) this._unwrap(moduleExports.Kafka.prototype, "consumer");
		};
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("kafkajs", [">=0.3.0 <3"], (moduleExports) => {
			unpatch(moduleExports);
			this._wrap(moduleExports?.Kafka?.prototype, "producer", this._getProducerPatch());
			this._wrap(moduleExports?.Kafka?.prototype, "consumer", this._getConsumerPatch());
			return moduleExports;
		}, unpatch);
		module.files.push(this._getClusterCaptureFile("kafkajs/src/producer/index.js"));
		module.files.push(this._getClusterCaptureFile("kafkajs/src/consumer/index.js"));
		return module;
	}
	_getClusterCaptureFile(path) {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(path, [">=0.3.0 <3"], (moduleExports) => {
			if (typeof moduleExports !== "function") return moduleExports;
			const originalFactory = moduleExports;
			return function wrappedFactory(params) {
				const client = originalFactory.call(this, params);
				if (params?.cluster) _clusterWeakMap.set(client, params.cluster);
				return client;
			};
		}, (moduleExports) => moduleExports);
	}
	_getConsumerPatch() {
		const instrumentation = this;
		return (original) => {
			return function consumer(...args) {
				const newConsumer = original.apply(this, args);
				if ((0, _opentelemetry_instrumentation.isWrapped)(newConsumer.run)) instrumentation._unwrap(newConsumer, "run");
				instrumentation._wrap(newConsumer, "run", instrumentation._getConsumerRunPatch());
				instrumentation._setKafkaEventListeners(newConsumer);
				return newConsumer;
			};
		};
	}
	_setKafkaEventListeners(kafkaObj) {
		if (kafkaObj[require_internal_types.EVENT_LISTENERS_SET]) return;
		if (kafkaObj.events?.REQUEST) kafkaObj.on(kafkaObj.events.REQUEST, this._recordClientDurationMetric.bind(this));
		kafkaObj[require_internal_types.EVENT_LISTENERS_SET] = true;
	}
	_recordClientDurationMetric(event) {
		const [address, port] = event.payload.broker.split(":");
		this._clientDuration.record(event.payload.duration / 1e3, {
			[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
			[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: `${event.payload.apiName}`,
			[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: address,
			[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: Number.parseInt(port, 10)
		});
	}
	_getProducerPatch() {
		const instrumentation = this;
		return (original) => {
			return function producer(...args) {
				const newProducer = original.apply(this, args);
				if ((0, _opentelemetry_instrumentation.isWrapped)(newProducer.sendBatch)) instrumentation._unwrap(newProducer, "sendBatch");
				instrumentation._wrap(newProducer, "sendBatch", instrumentation._getSendBatchPatch());
				if ((0, _opentelemetry_instrumentation.isWrapped)(newProducer.send)) instrumentation._unwrap(newProducer, "send");
				instrumentation._wrap(newProducer, "send", instrumentation._getSendPatch());
				if ((0, _opentelemetry_instrumentation.isWrapped)(newProducer.transaction)) instrumentation._unwrap(newProducer, "transaction");
				instrumentation._wrap(newProducer, "transaction", instrumentation._getProducerTransactionPatch());
				instrumentation._setKafkaEventListeners(newProducer);
				return newProducer;
			};
		};
	}
	_getConsumerRunPatch() {
		const instrumentation = this;
		return (original) => {
			return function run(...args) {
				const config = args[0];
				if (config?.eachMessage) {
					if ((0, _opentelemetry_instrumentation.isWrapped)(config.eachMessage)) instrumentation._unwrap(config, "eachMessage");
					instrumentation._wrap(config, "eachMessage", instrumentation._getConsumerEachMessagePatch(this));
				}
				if (config?.eachBatch) {
					if ((0, _opentelemetry_instrumentation.isWrapped)(config.eachBatch)) instrumentation._unwrap(config, "eachBatch");
					instrumentation._wrap(config, "eachBatch", instrumentation._getConsumerEachBatchPatch(this));
				}
				return original.call(this, config);
			};
		};
	}
	_getConsumerEachMessagePatch(kafkaClient) {
		const instrumentation = this;
		return (original) => {
			return function eachMessage(...args) {
				const payload = args[0];
				const propagatedContext = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, payload.message.headers, require_propagator.bufferTextMapGetter);
				const span = instrumentation._startConsumerSpan({
					topic: payload.topic,
					message: payload.message,
					operationType: require_semconv.MESSAGING_OPERATION_TYPE_VALUE_PROCESS,
					ctx: propagatedContext,
					kafkaClient,
					attributes: { [require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.partition) }
				});
				const pendingMetrics = [prepareDurationHistogram(instrumentation._processDuration, Date.now(), {
					[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
					[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "process",
					[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: payload.topic,
					[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.partition)
				}), prepareCounter(instrumentation._consumedMessages, 1, {
					[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
					[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "process",
					[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: payload.topic,
					[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.partition)
				})];
				const eachMessagePromise = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(propagatedContext, span), () => {
					return original.apply(this, args);
				});
				return instrumentation._endSpansOnPromise([span], pendingMetrics, eachMessagePromise);
			};
		};
	}
	_getConsumerEachBatchPatch(kafkaClient) {
		return (original) => {
			const instrumentation = this;
			return function eachBatch(...args) {
				const payload = args[0];
				const receivingSpan = instrumentation._startConsumerSpan({
					topic: payload.batch.topic,
					message: void 0,
					operationType: require_semconv.MESSAGING_OPERATION_TYPE_VALUE_RECEIVE,
					ctx: _opentelemetry_api.ROOT_CONTEXT,
					kafkaClient,
					attributes: {
						[require_semconv.ATTR_MESSAGING_BATCH_MESSAGE_COUNT]: payload.batch.messages.length,
						[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.batch.partition)
					}
				});
				return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), receivingSpan), () => {
					const startTime = Date.now();
					const spans = [];
					const pendingMetrics = [prepareCounter(instrumentation._consumedMessages, payload.batch.messages.length, {
						[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
						[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "process",
						[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: payload.batch.topic,
						[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.batch.partition)
					})];
					payload.batch.messages.forEach((message) => {
						const propagatedContext = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, message.headers, require_propagator.bufferTextMapGetter);
						const spanContext = _opentelemetry_api.trace.getSpan(propagatedContext)?.spanContext();
						let origSpanLink;
						if (spanContext) origSpanLink = { context: spanContext };
						spans.push(instrumentation._startConsumerSpan({
							topic: payload.batch.topic,
							message,
							operationType: require_semconv.MESSAGING_OPERATION_TYPE_VALUE_PROCESS,
							link: origSpanLink,
							kafkaClient,
							attributes: { [require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.batch.partition) }
						}));
						pendingMetrics.push(prepareDurationHistogram(instrumentation._processDuration, startTime, {
							[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
							[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "process",
							[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: payload.batch.topic,
							[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(payload.batch.partition)
						}));
					});
					const batchMessagePromise = original.apply(this, args);
					spans.unshift(receivingSpan);
					return instrumentation._endSpansOnPromise(spans, pendingMetrics, batchMessagePromise);
				});
			};
		};
	}
	_getProducerTransactionPatch() {
		const instrumentation = this;
		return (original) => {
			return function transaction(...args) {
				const transactionSpan = instrumentation.tracer.startSpan("transaction");
				const producer = this;
				const transactionPromise = original.apply(this, args);
				transactionPromise.then((transaction) => {
					const cluster = _clusterWeakMap.get(producer);
					if (cluster !== void 0) _clusterWeakMap.set(transaction, cluster);
					const originalSend = transaction.send;
					transaction.send = function send(...args) {
						return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), transactionSpan), () => {
							return instrumentation._getSendPatch()(originalSend).apply(this, args).catch((err) => {
								transactionSpan.setStatus({
									code: _opentelemetry_api.SpanStatusCode.ERROR,
									message: err?.message
								});
								transactionSpan.recordException(err);
								throw err;
							});
						});
					};
					const originalSendBatch = transaction.sendBatch;
					transaction.sendBatch = function sendBatch(...args) {
						return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), transactionSpan), () => {
							return instrumentation._getSendBatchPatch()(originalSendBatch).apply(this, args).catch((err) => {
								transactionSpan.setStatus({
									code: _opentelemetry_api.SpanStatusCode.ERROR,
									message: err?.message
								});
								transactionSpan.recordException(err);
								throw err;
							});
						});
					};
					const originalCommit = transaction.commit;
					transaction.commit = function commit(...args) {
						const originCommitPromise = originalCommit.apply(this, args).then(() => {
							transactionSpan.setStatus({ code: _opentelemetry_api.SpanStatusCode.OK });
						});
						return instrumentation._endSpansOnPromise([transactionSpan], [], originCommitPromise);
					};
					const originalAbort = transaction.abort;
					transaction.abort = function abort(...args) {
						const originAbortPromise = originalAbort.apply(this, args);
						return instrumentation._endSpansOnPromise([transactionSpan], [], originAbortPromise);
					};
				}).catch((err) => {
					transactionSpan.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err?.message
					});
					transactionSpan.recordException(err);
					transactionSpan.end();
				});
				return transactionPromise;
			};
		};
	}
	_getSendBatchPatch() {
		const instrumentation = this;
		return (original) => {
			return function sendBatch(...args) {
				const messages = args[0].topicMessages || [];
				const spans = [];
				const pendingMetrics = [];
				messages.forEach((topicMessage) => {
					topicMessage.messages.forEach((message) => {
						spans.push(instrumentation._startProducerSpan(topicMessage.topic, message, this));
						pendingMetrics.push(prepareCounter(instrumentation._sentMessages, 1, {
							[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
							[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "send",
							[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: topicMessage.topic,
							...message.partition !== void 0 ? { [require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(message.partition) } : {}
						}));
					});
				});
				const origSendResult = original.apply(this, args);
				return instrumentation._endSpansOnPromise(spans, pendingMetrics, origSendResult);
			};
		};
	}
	_getSendPatch() {
		const instrumentation = this;
		return (original) => {
			return function send(...args) {
				const record = args[0];
				const spans = record.messages.map((message) => {
					return instrumentation._startProducerSpan(record.topic, message, this);
				});
				const pendingMetrics = record.messages.map((m) => prepareCounter(instrumentation._sentMessages, 1, {
					[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
					[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "send",
					[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: record.topic,
					...m.partition !== void 0 ? { [require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: String(m.partition) } : {}
				}));
				const origSendResult = original.apply(this, args);
				return instrumentation._endSpansOnPromise(spans, pendingMetrics, origSendResult);
			};
		};
	}
	_endSpansOnPromise(spans, pendingMetrics, sendPromise) {
		return Promise.resolve(sendPromise).then((result) => {
			pendingMetrics.forEach((m) => m());
			return result;
		}).catch((reason) => {
			let errorMessage;
			let errorType = _opentelemetry_semantic_conventions.ERROR_TYPE_VALUE_OTHER;
			if (typeof reason === "string" || reason === void 0) errorMessage = reason;
			else if (typeof reason === "object" && Object.prototype.hasOwnProperty.call(reason, "message")) {
				errorMessage = reason.message;
				errorType = reason.constructor.name;
			}
			pendingMetrics.forEach((m) => m(errorType));
			spans.forEach((span) => {
				span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
				span.setStatus({
					code: _opentelemetry_api.SpanStatusCode.ERROR,
					message: errorMessage
				});
			});
			throw reason;
		}).finally(() => {
			spans.forEach((span) => span.end());
		});
	}
	_startConsumerSpan({ topic, message, operationType, ctx, link, attributes, kafkaClient }) {
		const operationName = operationType === "receive" ? "poll" : operationType;
		const clusterId = _readClusterId(kafkaClient);
		const span = this.tracer.startSpan(`${operationName} ${topic}`, {
			kind: operationType === "receive" ? _opentelemetry_api.SpanKind.CLIENT : _opentelemetry_api.SpanKind.CONSUMER,
			attributes: {
				...attributes,
				[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
				[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: topic,
				[require_semconv.ATTR_MESSAGING_OPERATION_TYPE]: operationType,
				[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: operationName,
				[require_semconv.ATTR_MESSAGING_KAFKA_MESSAGE_KEY]: message?.key ? String(message.key) : void 0,
				[require_semconv.ATTR_MESSAGING_KAFKA_MESSAGE_TOMBSTONE]: message?.key && message.value === null ? true : void 0,
				[require_semconv.ATTR_MESSAGING_KAFKA_OFFSET]: message?.offset,
				...clusterId !== void 0 ? { [require_semconv.ATTR_MESSAGING_KAFKA_CLUSTER_ID]: clusterId } : {}
			},
			links: link ? [link] : []
		}, ctx);
		const { consumerHook } = this.getConfig();
		if (consumerHook && message) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => consumerHook(span, {
			topic,
			message
		}), (e) => {
			if (e) this._diag.error("consumerHook error", e);
		}, true);
		return span;
	}
	_startProducerSpan(topic, message, kafkaClient) {
		const clusterId = _readClusterId(kafkaClient);
		const span = this.tracer.startSpan(`send ${topic}`, {
			kind: _opentelemetry_api.SpanKind.PRODUCER,
			attributes: {
				[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_KAFKA,
				[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: topic,
				[require_semconv.ATTR_MESSAGING_KAFKA_MESSAGE_KEY]: message.key ? String(message.key) : void 0,
				[require_semconv.ATTR_MESSAGING_KAFKA_MESSAGE_TOMBSTONE]: message.key && message.value === null ? true : void 0,
				[require_semconv.ATTR_MESSAGING_DESTINATION_PARTITION_ID]: message.partition !== void 0 ? String(message.partition) : void 0,
				[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "send",
				[require_semconv.ATTR_MESSAGING_OPERATION_TYPE]: require_semconv.MESSAGING_OPERATION_TYPE_VALUE_SEND,
				...clusterId !== void 0 ? { [require_semconv.ATTR_MESSAGING_KAFKA_CLUSTER_ID]: clusterId } : {}
			}
		});
		message.headers = message.headers ?? {};
		_opentelemetry_api.propagation.inject(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), message.headers);
		const { producerHook } = this.getConfig();
		if (producerHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => producerHook(span, {
			topic,
			message
		}), (e) => {
			if (e) this._diag.error("producerHook error", e);
		}, true);
		return span;
	}
};
exports.KafkaJsInstrumentation = KafkaJsInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map