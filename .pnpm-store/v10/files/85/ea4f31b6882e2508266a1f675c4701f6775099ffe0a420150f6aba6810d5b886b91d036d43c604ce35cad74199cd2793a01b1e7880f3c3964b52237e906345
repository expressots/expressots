"use strict";
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/services/bedrock-runtime.ts
var BedrockRuntimeServiceExtension = class BedrockRuntimeServiceExtension {
	tokenUsage;
	operationDuration;
	_diag = _opentelemetry_api.diag;
	updateMetricInstruments(meter) {
		this.tokenUsage = meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_TOKEN_USAGE, {
			unit: "{token}",
			description: "Measures number of input and output tokens used",
			valueType: _opentelemetry_api.ValueType.INT,
			advice: { explicitBucketBoundaries: [
				1,
				4,
				16,
				64,
				256,
				1024,
				4096,
				16384,
				65536,
				262144,
				1048576,
				4194304,
				16777216,
				67108864
			] }
		});
		this.operationDuration = meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_OPERATION_DURATION, {
			unit: "s",
			description: "GenAI operation duration",
			advice: { explicitBucketBoundaries: [
				.01,
				.02,
				.04,
				.08,
				.16,
				.32,
				.64,
				1.28,
				2.56,
				5.12,
				10.24,
				20.48,
				40.96,
				81.92
			] }
		});
	}
	requestPreSpanHook(request, config, diag) {
		switch (request.commandName) {
			case "Converse": return this.requestPreSpanHookConverse(request, config, diag, false);
			case "ConverseStream": return this.requestPreSpanHookConverse(request, config, diag, true);
			case "InvokeModel": return this.requestPreSpanHookInvokeModel(request, config, diag, false);
			case "InvokeModelWithResponseStream": return this.requestPreSpanHookInvokeModel(request, config, diag, true);
		}
		return { isIncoming: false };
	}
	requestPreSpanHookConverse(request, config, diag, isStream) {
		let spanName = require_semconv.GEN_AI_OPERATION_NAME_VALUE_CHAT;
		const spanAttributes = {
			[require_semconv.ATTR_GEN_AI_SYSTEM]: require_semconv.GEN_AI_SYSTEM_VALUE_AWS_BEDROCK,
			[require_semconv.ATTR_GEN_AI_OPERATION_NAME]: require_semconv.GEN_AI_OPERATION_NAME_VALUE_CHAT
		};
		const modelId = request.commandInput.modelId;
		if (modelId) {
			spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MODEL] = modelId;
			if (spanName) spanName += ` ${modelId}`;
		}
		const inferenceConfig = request.commandInput.inferenceConfig;
		if (inferenceConfig) {
			const { maxTokens, temperature, topP, stopSequences } = inferenceConfig;
			if (maxTokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = maxTokens;
			if (temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = temperature;
			if (topP !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = topP;
			if (stopSequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = stopSequences;
		}
		return {
			spanName,
			isIncoming: false,
			isStream,
			spanAttributes
		};
	}
	requestPreSpanHookInvokeModel(request, config, diag, isStream) {
		let spanName;
		const spanAttributes = { [require_semconv.ATTR_GEN_AI_SYSTEM]: require_semconv.GEN_AI_SYSTEM_VALUE_AWS_BEDROCK };
		const modelId = request.commandInput?.modelId;
		if (modelId) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MODEL] = modelId;
		if (request.commandInput?.body) {
			const requestBody = JSON.parse(request.commandInput.body);
			if (modelId.includes("amazon.titan")) {
				if (requestBody.textGenerationConfig?.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.textGenerationConfig.temperature;
				if (requestBody.textGenerationConfig?.topP !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.textGenerationConfig.topP;
				if (requestBody.textGenerationConfig?.maxTokenCount !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.textGenerationConfig.maxTokenCount;
				if (requestBody.textGenerationConfig?.stopSequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.textGenerationConfig.stopSequences;
			} else if (modelId.includes("amazon.nova")) {
				if (requestBody.inferenceConfig?.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.inferenceConfig.temperature;
				if (requestBody.inferenceConfig?.top_p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.inferenceConfig.top_p;
				if (requestBody.inferenceConfig?.max_new_tokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.inferenceConfig.max_new_tokens;
				if (requestBody.inferenceConfig?.stopSequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.inferenceConfig.stopSequences;
			} else if (modelId.includes("anthropic.claude")) {
				if (requestBody.max_tokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.max_tokens;
				if (requestBody.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.temperature;
				if (requestBody.top_p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.top_p;
				if (requestBody.stop_sequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.stop_sequences;
			} else if (modelId.includes("meta.llama")) {
				if (requestBody.max_gen_len !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.max_gen_len;
				if (requestBody.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.temperature;
				if (requestBody.top_p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.top_p;
			} else if (modelId.includes("cohere.command-r")) {
				if (requestBody.max_tokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.max_tokens;
				if (requestBody.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.temperature;
				if (requestBody.p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.p;
				if (requestBody.message !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS] = Math.ceil(requestBody.message.length / 6);
				if (requestBody.stop_sequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.stop_sequences;
			} else if (modelId.includes("cohere.command")) {
				if (requestBody.max_tokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.max_tokens;
				if (requestBody.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.temperature;
				if (requestBody.p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.p;
				if (requestBody.prompt !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS] = Math.ceil(requestBody.prompt.length / 6);
				if (requestBody.stop_sequences !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.stop_sequences;
			} else if (modelId.includes("mistral")) {
				if (requestBody.prompt !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS] = Math.ceil(requestBody.prompt.length / 6);
				if (requestBody.max_tokens !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestBody.max_tokens;
				if (requestBody.temperature !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestBody.temperature;
				if (requestBody.top_p !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestBody.top_p;
				if (requestBody.stop !== void 0) spanAttributes[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestBody.stop;
			}
		}
		return {
			spanName,
			isIncoming: false,
			isStream,
			spanAttributes
		};
	}
	responseHook(response, span, tracer, config, startTime) {
		if (!span.isRecording()) return;
		switch (response.request.commandName) {
			case "Converse": return this.responseHookConverse(response, span, tracer, config, startTime);
			case "ConverseStream": return this.responseHookConverseStream(response, span, tracer, config, startTime);
			case "InvokeModel": return this.responseHookInvokeModel(response, span, tracer, config);
			case "InvokeModelWithResponseStream": return this.responseHookInvokeModelWithResponseStream(response, span, tracer, config);
		}
	}
	responseHookConverse(response, span, tracer, config, startTime) {
		const { stopReason, usage } = response.data;
		BedrockRuntimeServiceExtension.setStopReason(span, stopReason);
		this.setUsage(response, span, usage, startTime);
	}
	responseHookConverseStream(response, span, tracer, config, startTime) {
		return {
			...response.data,
			stream: this.wrapConverseStreamResponse(response, response.data.stream, span, startTime)
		};
	}
	async *wrapConverseStreamResponse(response, stream, span, startTime) {
		try {
			let usage;
			for await (const item of stream) {
				BedrockRuntimeServiceExtension.setStopReason(span, item.messageStop?.stopReason);
				usage = item.metadata?.usage;
				yield item;
			}
			this.setUsage(response, span, usage, startTime);
		} finally {
			span.end();
		}
	}
	static setStopReason(span, stopReason) {
		if (stopReason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [stopReason]);
	}
	setUsage(response, span, usage, startTime) {
		const sharedMetricAttrs = {
			[require_semconv.ATTR_GEN_AI_SYSTEM]: require_semconv.GEN_AI_SYSTEM_VALUE_AWS_BEDROCK,
			[require_semconv.ATTR_GEN_AI_OPERATION_NAME]: require_semconv.GEN_AI_OPERATION_NAME_VALUE_CHAT,
			[require_semconv.ATTR_GEN_AI_REQUEST_MODEL]: response.request.commandInput.modelId
		};
		const durationSecs = (0, _opentelemetry_core.hrTimeToMilliseconds)((0, _opentelemetry_core.hrTimeDuration)(startTime, (0, _opentelemetry_core.hrTime)())) / 1e3;
		this.operationDuration.record(durationSecs, sharedMetricAttrs);
		if (usage) {
			const { inputTokens, outputTokens } = usage;
			if (inputTokens !== void 0) {
				span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, inputTokens);
				this.tokenUsage.record(inputTokens, {
					...sharedMetricAttrs,
					[require_semconv.ATTR_GEN_AI_TOKEN_TYPE]: require_semconv.GEN_AI_TOKEN_TYPE_VALUE_INPUT
				});
			}
			if (outputTokens !== void 0) {
				span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, outputTokens);
				this.tokenUsage.record(outputTokens, {
					...sharedMetricAttrs,
					[require_semconv.ATTR_GEN_AI_TOKEN_TYPE]: require_semconv.GEN_AI_TOKEN_TYPE_VALUE_OUTPUT
				});
			}
		}
	}
	responseHookInvokeModel(response, span, tracer, config) {
		const currentModelId = response.request.commandInput?.modelId;
		if (response.data?.body) {
			const decodedResponseBody = new TextDecoder().decode(response.data.body);
			const responseBody = JSON.parse(decodedResponseBody);
			if (currentModelId.includes("amazon.titan")) {
				if (responseBody.inputTextTokenCount !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, responseBody.inputTextTokenCount);
				if (responseBody.results?.[0]?.tokenCount !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, responseBody.results[0].tokenCount);
				if (responseBody.results?.[0]?.completionReason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.results[0].completionReason]);
			} else if (currentModelId.includes("amazon.nova")) {
				if (responseBody.usage !== void 0) {
					if (responseBody.usage.inputTokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, responseBody.usage.inputTokens);
					if (responseBody.usage.outputTokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, responseBody.usage.outputTokens);
				}
				if (responseBody.stopReason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.stopReason]);
			} else if (currentModelId.includes("anthropic.claude")) {
				if (responseBody.usage?.input_tokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, responseBody.usage.input_tokens);
				if (responseBody.usage?.output_tokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, responseBody.usage.output_tokens);
				if (responseBody.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.stop_reason]);
			} else if (currentModelId.includes("meta.llama")) {
				if (responseBody.prompt_token_count !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, responseBody.prompt_token_count);
				if (responseBody.generation_token_count !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, responseBody.generation_token_count);
				if (responseBody.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.stop_reason]);
			} else if (currentModelId.includes("cohere.command-r")) {
				if (responseBody.text !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, Math.ceil(responseBody.text.length / 6));
				if (responseBody.finish_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.finish_reason]);
			} else if (currentModelId.includes("cohere.command")) {
				if (responseBody.generations?.[0]?.text !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, Math.ceil(responseBody.generations[0].text.length / 6));
				if (responseBody.generations?.[0]?.finish_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.generations[0].finish_reason]);
			} else if (currentModelId.includes("mistral")) {
				if (responseBody.outputs?.[0]?.text !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, Math.ceil(responseBody.outputs[0].text.length / 6));
				if (responseBody.outputs?.[0]?.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [responseBody.outputs[0].stop_reason]);
			}
		}
	}
	async responseHookInvokeModelWithResponseStream(response, span, tracer, config) {
		const stream = response.data?.body;
		const modelId = response.request.commandInput?.modelId;
		if (!stream || !modelId) return;
		response.data.body = async function* () {
			const streamedText = { length: 0 };
			try {
				for await (const chunk of stream) {
					const parsedChunk = this.parseChunk(chunk?.chunk?.bytes);
					if (!parsedChunk) {} else if (modelId.includes("amazon.titan")) BedrockRuntimeServiceExtension.recordTitanAttributes(parsedChunk, span);
					else if (modelId.includes("anthropic.claude")) BedrockRuntimeServiceExtension.recordClaudeAttributes(parsedChunk, span);
					else if (modelId.includes("amazon.nova")) BedrockRuntimeServiceExtension.recordNovaAttributes(parsedChunk, span);
					else if (modelId.includes("meta.llama")) BedrockRuntimeServiceExtension.recordLlamaAttributes(parsedChunk, span);
					else if (modelId.includes("cohere.command-r")) BedrockRuntimeServiceExtension.recordCohereRAttributes(parsedChunk, span, streamedText);
					else if (modelId.includes("cohere.command")) BedrockRuntimeServiceExtension.recordCohereAttributes(parsedChunk, span, streamedText);
					else if (modelId.includes("mistral")) BedrockRuntimeServiceExtension.recordMistralAttributes(parsedChunk, span, streamedText);
					yield chunk;
				}
			} finally {
				span.end();
			}
		}.bind(this)();
		return response.data;
	}
	parseChunk(bytes) {
		if (!bytes || !(bytes instanceof Uint8Array)) return null;
		try {
			const str = Buffer.from(bytes).toString("utf-8");
			return JSON.parse(str);
		} catch (err) {
			this._diag.warn("Failed to parse streamed chunk", err);
			return null;
		}
	}
	static recordNovaAttributes(parsedChunk, span) {
		if (parsedChunk.metadata?.usage !== void 0) {
			if (parsedChunk.metadata?.usage.inputTokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, parsedChunk.metadata.usage.inputTokens);
			if (parsedChunk.metadata?.usage.outputTokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, parsedChunk.metadata.usage.outputTokens);
		}
		if (parsedChunk.messageStop?.stopReason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.messageStop.stopReason]);
	}
	static recordClaudeAttributes(parsedChunk, span) {
		if (parsedChunk.message?.usage?.input_tokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, parsedChunk.message.usage.input_tokens);
		if (parsedChunk.message?.usage?.output_tokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, parsedChunk.message.usage.output_tokens);
		if (parsedChunk.usage?.output_tokens !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, parsedChunk.usage.output_tokens);
		if (parsedChunk.delta?.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.delta.stop_reason]);
	}
	static recordTitanAttributes(parsedChunk, span) {
		if (parsedChunk.inputTextTokenCount !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, parsedChunk.inputTextTokenCount);
		if (parsedChunk.totalOutputTextTokenCount !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, parsedChunk.totalOutputTextTokenCount);
		if (parsedChunk.completionReason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.completionReason]);
	}
	static recordLlamaAttributes(parsedChunk, span) {
		if (parsedChunk.prompt_token_count !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, parsedChunk.prompt_token_count);
		if (parsedChunk.generation_token_count !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, parsedChunk.generation_token_count);
		if (parsedChunk.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.stop_reason]);
	}
	/**
	* Records the output tokens of a streamed chunk for the models whose chunks only carry
	* text. The last chunk reports the real count in `amazon-bedrock-invocationMetrics`;
	* until then the count is approximated over the text received so far.
	*/
	static recordStreamedOutputTokens(parsedChunk, span, streamedText, text) {
		const outputTokenCount = parsedChunk["amazon-bedrock-invocationMetrics"]?.outputTokenCount;
		if (typeof outputTokenCount === "number") span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, outputTokenCount);
		else if (text !== void 0) {
			streamedText.length += text.length;
			span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, Math.ceil(streamedText.length / 6));
		}
	}
	static recordMistralAttributes(parsedChunk, span, streamedText) {
		BedrockRuntimeServiceExtension.recordStreamedOutputTokens(parsedChunk, span, streamedText, parsedChunk.outputs?.[0]?.text);
		if (parsedChunk.outputs?.[0]?.stop_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.outputs[0].stop_reason]);
	}
	static recordCohereAttributes(parsedChunk, span, streamedText) {
		BedrockRuntimeServiceExtension.recordStreamedOutputTokens(parsedChunk, span, streamedText, parsedChunk.generations?.[0]?.text ?? (parsedChunk.is_finished || parsedChunk.text === "<EOS_TOKEN>" ? void 0 : parsedChunk.text));
		if (parsedChunk.generations?.[0]?.finish_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.generations[0].finish_reason]);
	}
	static recordCohereRAttributes(parsedChunk, span, streamedText) {
		BedrockRuntimeServiceExtension.recordStreamedOutputTokens(parsedChunk, span, streamedText, parsedChunk.text);
		if (parsedChunk.finish_reason !== void 0) span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_FINISH_REASONS, [parsedChunk.finish_reason]);
	}
};
exports.BedrockRuntimeServiceExtension = BedrockRuntimeServiceExtension;

//# sourceMappingURL=bedrock-runtime.cjs.map