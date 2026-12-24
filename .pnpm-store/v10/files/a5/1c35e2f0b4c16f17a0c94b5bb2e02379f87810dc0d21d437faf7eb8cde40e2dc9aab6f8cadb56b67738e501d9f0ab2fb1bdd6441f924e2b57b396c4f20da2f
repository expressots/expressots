"use strict";
const require_semconv = require("./semconv.cjs");
const require_semconv_obsolete = require("./semconv-obsolete.cjs");
const require_types = require("./types.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/amqplib.ts
/** @knipignore */
const supportedVersions = [">=0.5.5 <3"];
var AmqplibInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, {
			...require_types.DEFAULT_CONFIG,
			...config
		});
	}
	setConfig(config = {}) {
		super.setConfig({
			...require_types.DEFAULT_CONFIG,
			...config
		});
	}
	init() {
		const channelModelModuleFile = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("amqplib/lib/channel_model.js", supportedVersions, this.patchChannelModel.bind(this), this.unpatchChannelModel.bind(this));
		const callbackModelModuleFile = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("amqplib/lib/callback_model.js", supportedVersions, this.patchChannelModel.bind(this), this.unpatchChannelModel.bind(this));
		const connectModuleFile = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("amqplib/lib/connect.js", supportedVersions, this.patchConnect.bind(this), this.unpatchConnect.bind(this));
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("amqplib", supportedVersions, void 0, void 0, [
			channelModelModuleFile,
			connectModuleFile,
			callbackModelModuleFile
		]);
	}
	patchConnect(moduleExports) {
		moduleExports = this.unpatchConnect(moduleExports);
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.connect)) this._wrap(moduleExports, "connect", this.getConnectPatch.bind(this));
		return moduleExports;
	}
	unpatchConnect(moduleExports) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.connect)) this._unwrap(moduleExports, "connect");
		return moduleExports;
	}
	patchChannelModel(moduleExports, moduleVersion) {
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.publish)) this._wrap(moduleExports.Channel.prototype, "publish", this.getPublishPatch.bind(this, moduleVersion));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.consume)) this._wrap(moduleExports.Channel.prototype, "consume", this.getConsumePatch.bind(this, moduleVersion));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.ack)) this._wrap(moduleExports.Channel.prototype, "ack", this.getAckPatch.bind(this, false, "ack"));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.nack)) this._wrap(moduleExports.Channel.prototype, "nack", this.getAckPatch.bind(this, true, "nack"));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.reject)) this._wrap(moduleExports.Channel.prototype, "reject", this.getAckPatch.bind(this, true, "reject"));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.ackAll)) this._wrap(moduleExports.Channel.prototype, "ackAll", this.getAckAllPatch.bind(this, false, "ackAll"));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.nackAll)) this._wrap(moduleExports.Channel.prototype, "nackAll", this.getAckAllPatch.bind(this, true, "nackAll"));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.emit)) this._wrap(moduleExports.Channel.prototype, "emit", this.getChannelEmitPatch.bind(this));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(moduleExports.ConfirmChannel.prototype.publish)) this._wrap(moduleExports.ConfirmChannel.prototype, "publish", this.getConfirmedPublishPatch.bind(this, moduleVersion));
		return moduleExports;
	}
	unpatchChannelModel(moduleExports) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.publish)) this._unwrap(moduleExports.Channel.prototype, "publish");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.consume)) this._unwrap(moduleExports.Channel.prototype, "consume");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.ack)) this._unwrap(moduleExports.Channel.prototype, "ack");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.nack)) this._unwrap(moduleExports.Channel.prototype, "nack");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.reject)) this._unwrap(moduleExports.Channel.prototype, "reject");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.ackAll)) this._unwrap(moduleExports.Channel.prototype, "ackAll");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.nackAll)) this._unwrap(moduleExports.Channel.prototype, "nackAll");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Channel.prototype.emit)) this._unwrap(moduleExports.Channel.prototype, "emit");
		if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.ConfirmChannel.prototype.publish)) this._unwrap(moduleExports.ConfirmChannel.prototype, "publish");
		return moduleExports;
	}
	getConnectPatch(original) {
		return function patchedConnect(url, socketOptions, openCallback) {
			return original.call(this, url, socketOptions, function(err, conn) {
				if (err == null) {
					const urlAttributes = require_utils.getConnectionAttributesFromUrl(url);
					const serverAttributes = require_utils.getConnectionAttributesFromServer(conn);
					conn[require_utils.CONNECTION_ATTRIBUTES] = {
						...urlAttributes,
						...serverAttributes
					};
				}
				openCallback.apply(this, arguments);
			});
		};
	}
	getChannelEmitPatch(original) {
		const self = this;
		return function emit(eventName) {
			if (eventName === "close") {
				self.endAllSpansOnChannel(this, true, "channel closed", void 0);
				const activeTimer = this[require_utils.CHANNEL_CONSUME_TIMEOUT_TIMER];
				if (activeTimer) clearInterval(activeTimer);
				this[require_utils.CHANNEL_CONSUME_TIMEOUT_TIMER] = void 0;
			} else if (eventName === "error") self.endAllSpansOnChannel(this, true, "channel error", void 0);
			return original.apply(this, arguments);
		};
	}
	getAckAllPatch(isRejected, endOperation, original) {
		const self = this;
		return function ackAll(requeueOrEmpty) {
			self.endAllSpansOnChannel(this, isRejected, endOperation, requeueOrEmpty);
			return original.apply(this, arguments);
		};
	}
	getAckPatch(isRejected, endOperation, original) {
		const self = this;
		return function ack(message, allUpToOrRequeue, requeue) {
			const channel = this;
			const requeueResolved = endOperation === "reject" ? allUpToOrRequeue : requeue;
			const spansNotEnded = channel[require_utils.CHANNEL_SPANS_NOT_ENDED] ?? [];
			const msgIndex = spansNotEnded.findIndex((msgDetails) => msgDetails.msg === message);
			if (msgIndex < 0) self.endConsumerSpan(message, isRejected, endOperation, requeueResolved);
			else if (endOperation !== "reject" && allUpToOrRequeue) {
				for (let i = 0; i <= msgIndex; i++) self.endConsumerSpan(spansNotEnded[i].msg, isRejected, endOperation, requeueResolved);
				spansNotEnded.splice(0, msgIndex + 1);
			} else {
				self.endConsumerSpan(message, isRejected, endOperation, requeueResolved);
				spansNotEnded.splice(msgIndex, 1);
			}
			return original.apply(this, arguments);
		};
	}
	getConsumePatch(moduleVersion, original) {
		const self = this;
		return function consume(queue, onMessage, options) {
			const channel = this;
			if (!Object.prototype.hasOwnProperty.call(channel, require_utils.CHANNEL_SPANS_NOT_ENDED)) {
				const { consumeTimeoutMs } = self.getConfig();
				if (consumeTimeoutMs) {
					const timer = setInterval(() => {
						self.checkConsumeTimeoutOnChannel(channel);
					}, consumeTimeoutMs);
					timer.unref();
					channel[require_utils.CHANNEL_CONSUME_TIMEOUT_TIMER] = timer;
				}
				channel[require_utils.CHANNEL_SPANS_NOT_ENDED] = [];
			}
			const patchedOnMessage = function(msg) {
				if (!msg) return onMessage.call(this, msg);
				const headers = msg.properties.headers ?? {};
				let parentContext = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, headers);
				const exchange = msg.fields?.exchange;
				let links;
				if (self._config.useLinksForConsume) {
					const parentSpanContext = parentContext ? _opentelemetry_api.trace.getSpan(parentContext)?.spanContext() : void 0;
					parentContext = void 0;
					if (parentSpanContext) links = [{ context: parentSpanContext }];
				}
				const span = self.tracer.startSpan(`${queue} process`, {
					kind: _opentelemetry_api.SpanKind.CONSUMER,
					attributes: {
						...channel?.connection?.[require_utils.CONNECTION_ATTRIBUTES],
						[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION]: exchange,
						[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION_KIND]: require_semconv_obsolete.MESSAGING_DESTINATION_KIND_VALUE_TOPIC,
						[require_semconv_obsolete.ATTR_MESSAGING_RABBITMQ_ROUTING_KEY]: msg.fields?.routingKey,
						[require_semconv.ATTR_MESSAGING_OPERATION]: require_semconv_obsolete.MESSAGING_OPERATION_VALUE_PROCESS,
						[require_semconv_obsolete.OLD_ATTR_MESSAGING_MESSAGE_ID]: msg?.properties.messageId,
						[require_semconv_obsolete.ATTR_MESSAGING_CONVERSATION_ID]: msg?.properties.correlationId
					},
					links
				}, parentContext);
				const { consumeHook } = self.getConfig();
				if (consumeHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => consumeHook(span, {
					moduleVersion,
					msg
				}), (e) => {
					if (e) _opentelemetry_api.diag.error("amqplib instrumentation: consumerHook error", e);
				}, true);
				if (!options?.noAck) {
					channel[require_utils.CHANNEL_SPANS_NOT_ENDED].push({
						msg,
						timeOfConsume: (0, _opentelemetry_core.hrTime)()
					});
					msg[require_utils.MESSAGE_STORED_SPAN] = span;
				}
				const setContext = parentContext ? parentContext : _opentelemetry_api.ROOT_CONTEXT;
				_opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(setContext, span), () => {
					onMessage.call(this, msg);
				});
				if (options?.noAck) {
					self.callConsumeEndHook(span, msg, false, "auto ack");
					span.end();
				}
			};
			arguments[1] = patchedOnMessage;
			return original.apply(this, arguments);
		};
	}
	getConfirmedPublishPatch(moduleVersion, original) {
		const self = this;
		return function confirmedPublish(exchange, routingKey, content, options, callback) {
			const channel = this;
			const { span, modifiedOptions } = self.createPublishSpan(self, exchange, routingKey, channel, options);
			const { publishHook } = self.getConfig();
			if (publishHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => publishHook(span, {
				moduleVersion,
				exchange,
				routingKey,
				content,
				options: modifiedOptions,
				isConfirmChannel: true
			}), (e) => {
				if (e) _opentelemetry_api.diag.error("amqplib instrumentation: publishHook error", e);
			}, true);
			const patchedOnConfirm = function(err, ok) {
				try {
					callback?.call(this, err, ok);
				} finally {
					const { publishConfirmHook } = self.getConfig();
					if (publishConfirmHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => publishConfirmHook(span, {
						moduleVersion,
						exchange,
						routingKey,
						content,
						options,
						isConfirmChannel: true,
						confirmError: err
					}), (e) => {
						if (e) _opentelemetry_api.diag.error("amqplib instrumentation: publishConfirmHook error", e);
					}, true);
					if (err) span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: "message confirmation has been nack'ed"
					});
					span.end();
				}
			};
			const markedContext = require_utils.markConfirmChannelTracing(_opentelemetry_api.context.active());
			const argumentsCopy = [...arguments];
			argumentsCopy[3] = modifiedOptions;
			argumentsCopy[4] = _opentelemetry_api.context.bind(require_utils.unmarkConfirmChannelTracing(_opentelemetry_api.trace.setSpan(markedContext, span)), patchedOnConfirm);
			return _opentelemetry_api.context.with(markedContext, original.bind(this, ...argumentsCopy));
		};
	}
	getPublishPatch(moduleVersion, original) {
		const self = this;
		return function publish(exchange, routingKey, content, options) {
			if (require_utils.isConfirmChannelTracing(_opentelemetry_api.context.active())) return original.apply(this, arguments);
			else {
				const channel = this;
				const { span, modifiedOptions } = self.createPublishSpan(self, exchange, routingKey, channel, options);
				const { publishHook } = self.getConfig();
				if (publishHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => publishHook(span, {
					moduleVersion,
					exchange,
					routingKey,
					content,
					options: modifiedOptions,
					isConfirmChannel: false
				}), (e) => {
					if (e) _opentelemetry_api.diag.error("amqplib instrumentation: publishHook error", e);
				}, true);
				const argumentsCopy = [...arguments];
				argumentsCopy[3] = modifiedOptions;
				const originalRes = original.apply(this, argumentsCopy);
				span.end();
				return originalRes;
			}
		};
	}
	createPublishSpan(self, exchange, routingKey, channel, options) {
		const normalizedExchange = require_utils.normalizeExchange(exchange);
		const span = self.tracer.startSpan(`publish ${normalizedExchange}`, {
			kind: _opentelemetry_api.SpanKind.PRODUCER,
			attributes: {
				...channel.connection[require_utils.CONNECTION_ATTRIBUTES],
				[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION]: exchange,
				[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION_KIND]: require_semconv_obsolete.MESSAGING_DESTINATION_KIND_VALUE_TOPIC,
				[require_semconv_obsolete.ATTR_MESSAGING_RABBITMQ_ROUTING_KEY]: routingKey,
				[require_semconv_obsolete.OLD_ATTR_MESSAGING_MESSAGE_ID]: options?.messageId,
				[require_semconv_obsolete.ATTR_MESSAGING_CONVERSATION_ID]: options?.correlationId
			}
		});
		const modifiedOptions = options ?? {};
		modifiedOptions.headers = modifiedOptions.headers ?? {};
		_opentelemetry_api.propagation.inject(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), modifiedOptions.headers);
		return {
			span,
			modifiedOptions
		};
	}
	endConsumerSpan(message, isRejected, operation, requeue) {
		const storedSpan = message[require_utils.MESSAGE_STORED_SPAN];
		if (!storedSpan) return;
		if (isRejected !== false) storedSpan.setStatus({
			code: _opentelemetry_api.SpanStatusCode.ERROR,
			message: operation !== "channel closed" && operation !== "channel error" ? `${operation} called on message${requeue === true ? " with requeue" : requeue === false ? " without requeue" : ""}` : operation
		});
		this.callConsumeEndHook(storedSpan, message, isRejected, operation);
		storedSpan.end();
		message[require_utils.MESSAGE_STORED_SPAN] = void 0;
	}
	endAllSpansOnChannel(channel, isRejected, operation, requeue) {
		(channel[require_utils.CHANNEL_SPANS_NOT_ENDED] ?? []).forEach((msgDetails) => {
			this.endConsumerSpan(msgDetails.msg, isRejected, operation, requeue);
		});
		channel[require_utils.CHANNEL_SPANS_NOT_ENDED] = [];
	}
	callConsumeEndHook(span, msg, rejected, endOperation) {
		const { consumeEndHook } = this.getConfig();
		if (!consumeEndHook) return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => consumeEndHook(span, {
			msg,
			rejected,
			endOperation
		}), (e) => {
			if (e) _opentelemetry_api.diag.error("amqplib instrumentation: consumerEndHook error", e);
		}, true);
	}
	checkConsumeTimeoutOnChannel(channel) {
		const currentTime = (0, _opentelemetry_core.hrTime)();
		const spansNotEnded = channel[require_utils.CHANNEL_SPANS_NOT_ENDED] ?? [];
		let i;
		const { consumeTimeoutMs } = this.getConfig();
		for (i = 0; i < spansNotEnded.length; i++) {
			const currMessage = spansNotEnded[i];
			const timeFromConsume = (0, _opentelemetry_core.hrTimeDuration)(currMessage.timeOfConsume, currentTime);
			if ((0, _opentelemetry_core.hrTimeToMilliseconds)(timeFromConsume) < consumeTimeoutMs) break;
			this.endConsumerSpan(currMessage.msg, null, "instrumentation timeout", true);
		}
		spansNotEnded.splice(0, i);
	}
};
exports.AmqplibInstrumentation = AmqplibInstrumentation;

//# sourceMappingURL=amqplib.cjs.map