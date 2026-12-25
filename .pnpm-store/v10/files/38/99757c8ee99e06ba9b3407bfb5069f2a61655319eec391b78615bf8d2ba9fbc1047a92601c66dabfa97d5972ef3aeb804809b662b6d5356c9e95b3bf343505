import { convertResponsesInputToMessages, convertResponsesOutputToMessages, deriveResponsesFinishReason, extractResponsesConversationId, extractResponsesSystemInstructions, hasCompactionItems } from "./responses.mjs";
import { ChatStreamAccumulator, extractChatInputMessages, extractChatOutputMessages, extractChatTokenUsage, extractResponsesTokenUsage, inferEmbeddingDimensions, normalizeChatFinishReason, parseBaseURL, responseFormatToOutputType } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { context } from "@opentelemetry/api";
import { isTracingSuppressed } from "@opentelemetry/core";
import { ATTR_GEN_AI_CONVERSATION_COMPACTED, ATTR_GEN_AI_CONVERSATION_ID, ATTR_GEN_AI_OUTPUT_TYPE, GEN_AI_FINISH_REASON_VALUE_ERROR, GEN_AI_OPERATION_NAME_VALUE_CHAT, GEN_AI_OPERATION_NAME_VALUE_EMBEDDINGS, GEN_AI_PROVIDER_NAME_VALUE_OPENAI, TelemetryHandler } from "@opentelemetry/genai-util";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
// src/instrumentation.ts
/** @knipignore */
var OpenAIInstrumentation = class extends InstrumentationBase {
	_telemetryHandler;
	_tracerProvider;
	_meterProvider;
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	setConfig(config = {}) {
		super.setConfig(config);
		this._telemetryHandler = void 0;
	}
	setTracerProvider(provider) {
		super.setTracerProvider(provider);
		this._tracerProvider = provider;
		this._telemetryHandler = void 0;
	}
	setMeterProvider(provider) {
		super.setMeterProvider(provider);
		this._meterProvider = provider;
		this._telemetryHandler = void 0;
	}
	_getTelemetryHandler() {
		return this._telemetryHandler ??= new TelemetryHandler({
			instrumentationName: PACKAGE_NAME,
			instrumentationVersion: PACKAGE_VERSION,
			tracerProvider: this._tracerProvider,
			meterProvider: this._meterProvider,
			diag: this._diag,
			config: this.getConfig()
		});
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("openai", [">=4.19.0 <7"], (module) => {
			const modExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			this._wrap(modExports.OpenAI.Chat.Completions.prototype, "create", this._getPatchedChatCompletionsCreate());
			this._wrap(modExports.OpenAI.Embeddings.prototype, "create", this._getPatchedEmbeddingsCreate());
			if (modExports.OpenAI.Responses) this._wrap(modExports.OpenAI.Responses.prototype, "create", this._getPatchedResponsesCreate());
			return modExports;
		}, (module) => {
			const modExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			this._unwrap(modExports.OpenAI.Chat.Completions.prototype, "create");
			this._unwrap(modExports.OpenAI.Embeddings.prototype, "create");
			if (modExports.OpenAI.Responses) this._unwrap(modExports.OpenAI.Responses.prototype, "create");
		})];
	}
	_failInvocation(invocation, err) {
		invocation.fail({ exception: err instanceof Error ? err : void 0 });
	}
	_observeResponse(promise, invocation, onParsed) {
		let parsing = false;
		let observed = false;
		const fail = (err) => this._failInvocation(invocation, err);
		try {
			const descriptor = Object.getOwnPropertyDescriptor(promise, "parseResponse");
			const parse = descriptor?.value;
			const transport = Object.getOwnPropertyDescriptor(promise, "responsePromise")?.value;
			if (typeof parse === "function" && descriptor?.writable && transport instanceof Promise) {
				transport.catch(fail);
				const diag = this._diag;
				Object.defineProperty(promise, "parseResponse", {
					...descriptor,
					value(...args) {
						parsing = true;
						let result;
						try {
							result = parse.apply(this, args);
						} catch (err) {
							fail(err);
							throw err;
						}
						Promise.resolve(result).then((value) => {
							if (!observed && !invocation.isEnded()) {
								observed = true;
								try {
									onParsed(value);
								} catch (err) {
									diag.error("Unable to observe parsed OpenAI response", err);
									invocation.stop();
								}
							}
						}, fail);
						return result;
					}
				});
				observeRawResponses(promise, () => {
					if (!parsing) setImmediate(() => {
						if (!parsing) invocation.stop();
					});
				});
			} else {
				this._diag.warn("OpenAI response parser unavailable, recording request metadata only");
				promise.asResponse().then(() => invocation.stop(), fail);
			}
		} catch (err) {
			this._diag.error("Unable to observe OpenAI APIPromise", err);
			invocation.stop();
		}
	}
	_attachStreamTelemetry(apiPromise, handler, invocation, createOptions) {
		this._observeResponse(apiPromise, invocation, (stream) => {
			const wrap = (source) => handler.wrapAsyncStream(source, {
				invocation,
				...createOptions()
			});
			if (!hasIteratorFactory(stream)) {
				wrap(stream);
				return;
			}
			const original = stream.iterator.bind(stream);
			let claimed = false;
			stream.iterator = () => {
				if (claimed || invocation.isEnded()) return original();
				let iterator;
				try {
					iterator = invocation.withContext(original);
				} catch (error) {
					this._failInvocation(invocation, error);
					throw error;
				}
				let selected = iterator;
				const select = () => {
					if (!claimed && !invocation.isEnded()) {
						claimed = true;
						selected = wrap({ [Symbol.asyncIterator]: () => iterator })[Symbol.asyncIterator]();
					}
					return selected;
				};
				return {
					next: (...args) => select().next(...args),
					return: async (value) => select().return?.(value) ?? {
						done: true,
						value
					},
					throw: async (error) => {
						const target = select();
						if (target.throw) return target.throw(error);
						await target.return?.();
						throw error;
					},
					[Symbol.asyncIterator]() {
						return this;
					}
				};
			};
		});
		return apiPromise;
	}
	_getPatchedChatCompletionsCreate() {
		const self = this;
		return (original) => {
			return function patchedCreate(...args) {
				if (!self.isEnabled() || isTracingSuppressed(context.active())) return original.apply(this, args);
				const params = args[0];
				const handler = self._getTelemetryHandler();
				let invocation;
				try {
					invocation = self._startChatCompletionsInvocation(handler, params, this?._client?.baseURL);
				} catch (err) {
					self._diag.error("unexpected error starting span:", err);
					return original.apply(this, args);
				}
				let apiPromise;
				try {
					apiPromise = invocation.withContext(() => original.apply(this, args));
				} catch (err) {
					self._failInvocation(invocation, err);
					throw err;
				}
				if (isStreamPromise(params, apiPromise)) return self._attachStreamTelemetry(apiPromise, handler, invocation, () => {
					const accumulator = new ChatStreamAccumulator(invocation.shouldCaptureContent());
					return {
						onChunk: (chunk) => {
							accumulator.onChunk(chunk, invocation);
						},
						onEnd: () => {
							accumulator.finalize(invocation);
						}
					};
				});
				self._observeResponse(apiPromise, invocation, (result) => {
					self._onChatCompletionsCreateResult(invocation, result);
				});
				return apiPromise;
			};
		};
	}
	_startChatCompletionsInvocation(handler, params, baseURL) {
		const { serverAddress, serverPort } = parseBaseURL(baseURL, this._diag);
		const maxTokens = typeof params.max_completion_tokens === "number" ? params.max_completion_tokens : typeof params.max_tokens === "number" ? params.max_tokens : void 0;
		const stopSequences = params.stop == null ? void 0 : Array.isArray(params.stop) ? params.stop : [params.stop];
		const initialAttrs = {};
		const outputType = responseFormatToOutputType(params.response_format);
		if (outputType) initialAttrs[ATTR_GEN_AI_OUTPUT_TYPE] = outputType;
		const captureContent = handler.shouldCaptureContent();
		return handler.startInference({
			providerName: GEN_AI_PROVIDER_NAME_VALUE_OPENAI,
			operationName: GEN_AI_OPERATION_NAME_VALUE_CHAT,
			requestModel: params.model,
			serverAddress,
			serverPort,
			attributes: initialAttrs,
			requestOptions: {
				temperature: params.temperature ?? void 0,
				topP: params.top_p ?? void 0,
				maxTokens,
				stopSequences,
				frequencyPenalty: params.frequency_penalty ?? void 0,
				presencePenalty: params.presence_penalty ?? void 0,
				choiceCount: params.n ?? void 0,
				seed: params.seed ?? void 0,
				stream: params.stream ? true : void 0,
				reasoningLevel: params.reasoning_effort ?? void 0
			},
			inputMessages: captureContent ? extractChatInputMessages(params.messages) : void 0
		});
	}
	_onChatCompletionsCreateResult(invocation, result) {
		try {
			if (result.id) invocation.setResponseId(result.id);
			if (result.model) invocation.setResponseModel(result.model);
			if (Array.isArray(result.choices)) {
				invocation.setFinishReasons(result.choices.map((c) => normalizeChatFinishReason(c.finish_reason)));
				if (invocation.shouldCaptureContent()) invocation.addOutputMessages(extractChatOutputMessages(result.choices));
			}
			const usage = extractChatTokenUsage(result.usage);
			if (usage) invocation.setUsage(usage);
		} catch (err) {
			this._diag.error("unexpected error getting telemetry from chat result:", err);
		} finally {
			invocation.stop();
		}
	}
	_getPatchedEmbeddingsCreate() {
		const self = this;
		return (original) => {
			return function patchedCreate(...args) {
				if (!self.isEnabled() || isTracingSuppressed(context.active())) return original.apply(this, args);
				const params = args[0];
				const handler = self._getTelemetryHandler();
				let invocation;
				try {
					invocation = self._startEmbeddingsInvocation(handler, params, this?._client?.baseURL);
				} catch (err) {
					self._diag.error("unexpected error starting span:", err);
					return original.apply(this, args);
				}
				let apiPromise;
				try {
					apiPromise = invocation.withContext(() => original.apply(this, args));
				} catch (err) {
					self._failInvocation(invocation, err);
					throw err;
				}
				self._observeResponse(apiPromise, invocation, (result) => {
					self._onEmbeddingsCreateResult(invocation, params, result);
				});
				return apiPromise;
			};
		};
	}
	_startEmbeddingsInvocation(handler, params, baseURL) {
		const { serverAddress, serverPort } = parseBaseURL(baseURL, this._diag);
		return handler.startEmbedding({
			providerName: GEN_AI_PROVIDER_NAME_VALUE_OPENAI,
			operationName: GEN_AI_OPERATION_NAME_VALUE_EMBEDDINGS,
			requestModel: params.model,
			encodingFormats: params.encoding_format != null ? [params.encoding_format] : void 0,
			dimensionCount: params.dimensions ?? void 0,
			serverAddress,
			serverPort
		});
	}
	_onEmbeddingsCreateResult(invocation, params, result) {
		try {
			if (result.model) invocation.setResponseModel(result.model);
			if (params.dimensions == null) {
				const inferredDims = inferEmbeddingDimensions(result.data?.[0]?.embedding);
				if (inferredDims !== void 0) invocation.setDimensionCount(inferredDims);
			}
			if (result.usage?.prompt_tokens !== void 0) invocation.setUsage(result.usage.prompt_tokens);
		} catch (err) {
			this._diag.error("unexpected error getting telemetry from embeddings result:", err);
		} finally {
			invocation.stop();
		}
	}
	_getPatchedResponsesCreate() {
		const self = this;
		return (original) => {
			return function patchedCreate(...args) {
				if (!self.isEnabled() || isTracingSuppressed(context.active())) return original.apply(this, args);
				const params = args[0];
				const handler = self._getTelemetryHandler();
				let invocation;
				try {
					invocation = self._startResponsesInvocation(handler, params, this?._client?.baseURL);
				} catch (err) {
					self._diag.error("unexpected error starting span:", err);
					return original.apply(this, args);
				}
				let apiPromise;
				try {
					apiPromise = invocation.withContext(() => original.apply(this, args));
				} catch (err) {
					self._failInvocation(invocation, err);
					throw err;
				}
				if (isStreamPromise(params, apiPromise)) return self._attachStreamTelemetry(apiPromise, handler, invocation, () => self._createResponsesStreamHooks(invocation));
				self._observeResponse(apiPromise, invocation, (result) => {
					self._onResponsesCreateResult(invocation, result);
				});
				return apiPromise;
			};
		};
	}
	_startResponsesInvocation(handler, params, baseURL) {
		const { serverAddress, serverPort } = parseBaseURL(baseURL, this._diag);
		const conversationId = extractResponsesConversationId(params.conversation);
		const outputType = responseFormatToOutputType(params.text?.format);
		const initialAttrs = {};
		if (outputType) initialAttrs[ATTR_GEN_AI_OUTPUT_TYPE] = outputType;
		if (hasCompactionItems(params.input)) initialAttrs[ATTR_GEN_AI_CONVERSATION_COMPACTED] = true;
		const captureContent = handler.shouldCaptureContent();
		return handler.startInference({
			providerName: GEN_AI_PROVIDER_NAME_VALUE_OPENAI,
			operationName: GEN_AI_OPERATION_NAME_VALUE_CHAT,
			requestModel: params.model,
			conversationId,
			serverAddress,
			serverPort,
			attributes: initialAttrs,
			requestOptions: {
				temperature: params.temperature ?? void 0,
				topP: params.top_p ?? void 0,
				maxTokens: params.max_output_tokens ?? void 0,
				stream: params.stream ? true : void 0,
				reasoningLevel: params.reasoning?.effort ?? void 0
			},
			systemInstructions: captureContent ? extractResponsesSystemInstructions(params.instructions) : void 0,
			inputMessages: captureContent ? convertResponsesInputToMessages(params.input) : void 0
		});
	}
	_createResponsesStreamHooks(invocation) {
		const completedItems = invocation.shouldCaptureContent() ? [] : void 0;
		const completedTypes = completedItems ?? [];
		let terminalResponse;
		let streamErrorType;
		return {
			onChunk: (event) => {
				switch (event.type) {
					case "response.created":
					case "response.in_progress": {
						const response = event.response;
						if (response.id) invocation.setResponseId(response.id);
						if (response.model) invocation.setResponseModel(response.model);
						const convId = extractResponsesConversationId(response.conversation);
						if (convId) invocation.setAttribute(ATTR_GEN_AI_CONVERSATION_ID, convId);
						break;
					}
					case "response.output_item.done":
						if (completedItems) completedItems.push(event.item);
						else completedTypes.push({ type: event.item.type });
						break;
					case "response.completed":
					case "response.incomplete":
						terminalResponse = event.response;
						break;
					case "response.failed":
						terminalResponse = event.response;
						streamErrorType = event.response.error?.code ?? "response_failed";
						break;
					case "error": streamErrorType = event.code ?? "stream_error";
				}
			},
			onEnd: () => {
				if (terminalResponse) this._applyResponsesMetadataAndContent(invocation, terminalResponse, completedItems, completedTypes);
				else if (completedTypes.length > 0) {
					if (hasCompactionItems(completedTypes)) invocation.setAttribute(ATTR_GEN_AI_CONVERSATION_COMPACTED, true);
					if (completedItems) invocation.addOutputMessages(convertResponsesOutputToMessages(completedItems, GEN_AI_FINISH_REASON_VALUE_ERROR));
				}
				if (streamErrorType) invocation.fail({ errorType: streamErrorType });
			}
		};
	}
	_applyResponsesMetadataAndContent(invocation, result, fallbackItems, fallbackTypes = []) {
		if (result.id) invocation.setResponseId(result.id);
		if (result.model) invocation.setResponseModel(result.model);
		const convId = extractResponsesConversationId(result.conversation);
		if (convId) invocation.setAttribute(ATTR_GEN_AI_CONVERSATION_ID, convId);
		const usage = extractResponsesTokenUsage(result.usage);
		if (usage) invocation.setUsage(usage);
		const outputItems = Array.isArray(result.output) && result.output.length > 0 ? result.output : fallbackItems ?? [];
		const itemTypes = outputItems.length ? outputItems : fallbackTypes;
		if (hasCompactionItems(itemTypes)) invocation.setAttribute(ATTR_GEN_AI_CONVERSATION_COMPACTED, true);
		const finishReason = deriveResponsesFinishReason(itemTypes, result.status, result.incomplete_details);
		if (finishReason) invocation.setFinishReasons([finishReason]);
		if (invocation.shouldCaptureContent() && outputItems.length > 0) invocation.addOutputMessages(convertResponsesOutputToMessages(outputItems, finishReason));
	}
	_onResponsesCreateResult(invocation, result) {
		let errorType;
		try {
			this._applyResponsesMetadataAndContent(invocation, result);
			if (result.status === "failed") errorType = result.error?.code ?? "response_failed";
		} catch (err) {
			this._diag.error("unexpected error getting telemetry from responses result:", err);
		} finally {
			if (errorType) invocation.fail({ errorType });
			else invocation.stop();
		}
	}
};
function observeRawResponses(request, onRaw) {
	const asResponse = request.asResponse.bind(request);
	request.asResponse = () => asResponse().then((response) => {
		onRaw();
		return response;
	});
	const unwrap = request._thenUnwrap.bind(request);
	request._thenUnwrap = (transform) => {
		const derived = unwrap(transform);
		observeRawResponses(derived, onRaw);
		return derived;
	};
}
function hasIteratorFactory(stream) {
	return "iterator" in stream && typeof stream.iterator === "function";
}
function isStreamPromise(params, value) {
	return Boolean(params?.stream);
}
export { OpenAIInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map