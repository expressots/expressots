"use strict";
const require_environment_variables = require("./environment-variables.cjs");
const require_agent = require("./invocations/agent.cjs");
const require_embedding = require("./invocations/embedding.cjs");
const require_inference = require("./invocations/inference.cjs");
const require_tool = require("./invocations/tool.cjs");
const require_metrics = require("./metrics.cjs");
const require_semconv = require("./semconv.cjs");
const require_stream = require("./stream.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/handler.ts
const ALL_TOKEN_MODALITIES = [
	require_semconv.GEN_AI_TOKEN_MODALITY_VALUE_TEXT,
	require_semconv.GEN_AI_TOKEN_MODALITY_VALUE_AUDIO,
	require_semconv.GEN_AI_TOKEN_MODALITY_VALUE_IMAGE,
	require_semconv.GEN_AI_TOKEN_MODALITY_VALUE_UNKNOWN
];
/**
* Central lifecycle handler and façade for GenAI telemetry collection.
*
* @experimental This class is experimental and subject to change.
*/
var TelemetryHandler = class {
	_tracer;
	_meter;
	_diag;
	_configContentCaptureMode;
	_hasEvaluatedEnv = false;
	_lastEnvVal;
	_cachedEnvMode;
	_operationDurationHistogram;
	_inferenceDurationHistogram;
	_embeddingsDurationHistogram;
	_embeddingsInputTokenOperationHistogram;
	_inputTokenOperationHistogram;
	_outputTokenOperationHistogram;
	_inputTokenUsageCounter;
	_outputTokenUsageCounter;
	_cacheReadInputTokenUsageCounter;
	_cacheWriteInputTokenUsageCounter;
	_reasoningOutputTokenUsageCounter;
	_timeToFirstChunkHistogram;
	_timePerOutputChunkHistogram;
	_executeToolDurationHistogram;
	_invokeAgentDurationHistogram;
	_invokeAgentInferenceCallsHistogram;
	_invokeAgentToolCallsHistogram;
	_clientInvokeAgentDurationHistogram;
	constructor(options) {
		const { instrumentationName, instrumentationVersion } = options;
		const tracerProvider = options.tracerProvider ?? _opentelemetry_api.trace.getTracerProvider();
		this._tracer = tracerProvider.getTracer(instrumentationName, instrumentationVersion, { schemaUrl: require_semconv.GEN_AI_SCHEMA_URL });
		const meterProvider = options.meterProvider ?? _opentelemetry_api.metrics.getMeterProvider();
		this._meter = meterProvider.getMeter(instrumentationName, instrumentationVersion, { schemaUrl: require_semconv.GEN_AI_SCHEMA_URL });
		this._diag = options.diag ?? _opentelemetry_api.diag;
		this._configContentCaptureMode = options.config?.captureContent !== void 0 ? require_environment_variables.parseContentCaptureMode(options.config.captureContent, this._diag) : void 0;
		this._operationDurationHistogram = require_metrics.createDurationHistogram(this._meter);
		this._inferenceDurationHistogram = require_metrics.createInferenceDurationHistogram(this._meter);
		this._embeddingsDurationHistogram = require_metrics.createEmbeddingsDurationHistogram(this._meter);
		this._embeddingsInputTokenOperationHistogram = require_metrics.createEmbeddingsInputTokenOperationHistogram(this._meter);
		this._inputTokenOperationHistogram = require_metrics.createInputTokenOperationHistogram(this._meter);
		this._outputTokenOperationHistogram = require_metrics.createOutputTokenOperationHistogram(this._meter);
		this._inputTokenUsageCounter = require_metrics.createInputTokenUsageCounter(this._meter);
		this._outputTokenUsageCounter = require_metrics.createOutputTokenUsageCounter(this._meter);
		this._cacheReadInputTokenUsageCounter = require_metrics.createCacheReadInputTokenUsageCounter(this._meter);
		this._cacheWriteInputTokenUsageCounter = require_metrics.createCacheWriteInputTokenUsageCounter(this._meter);
		this._reasoningOutputTokenUsageCounter = require_metrics.createReasoningOutputTokenUsageCounter(this._meter);
		this._timeToFirstChunkHistogram = require_metrics.createTimeToFirstChunkHistogram(this._meter);
		this._timePerOutputChunkHistogram = require_metrics.createTimePerOutputChunkHistogram(this._meter);
		this._executeToolDurationHistogram = require_metrics.createExecuteToolDurationHistogram(this._meter);
		this._invokeAgentDurationHistogram = require_metrics.createInvokeAgentDurationHistogram(this._meter);
		this._invokeAgentInferenceCallsHistogram = require_metrics.createInvokeAgentInferenceCallsHistogram(this._meter);
		this._invokeAgentToolCallsHistogram = require_metrics.createInvokeAgentToolCallsHistogram(this._meter);
		this._clientInvokeAgentDurationHistogram = require_metrics.createClientInvokeAgentDurationHistogram(this._meter);
	}
	/**
	* Return the Tracer instance.
	*/
	getTracer() {
		return this._tracer;
	}
	/**
	* Return the Meter instance.
	*/
	getMeter() {
		return this._meter;
	}
	/**
	* Return the DiagLogger instance.
	*/
	getDiag() {
		return this._diag;
	}
	/**
	* Return the active ContentCaptureMode.
	*
	* Precedence:
	* 1. Explicit `config.captureContent` when provided (allows per-instrumentation
	*    overrides, including opting out with `'no_content'` while the env var is
	*    `'SPAN_ONLY'`).
	* 2. `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` evaluated dynamically so
	*    environment changes take effect without recreating the handler.
	* 3. Default `'no_content'`.
	*/
	getContentCaptureMode() {
		if (this._configContentCaptureMode !== void 0) return this._configContentCaptureMode;
		const envVal = (0, _opentelemetry_core.getStringFromEnv)(require_environment_variables.ENV_GENAI_CAPTURE_CONTENT);
		if (!this._hasEvaluatedEnv || envVal !== this._lastEnvVal) {
			this._hasEvaluatedEnv = true;
			this._lastEnvVal = envVal;
			this._cachedEnvMode = envVal !== void 0 ? require_environment_variables.parseContentCaptureMode(envVal, this._diag) : void 0;
		}
		return this._cachedEnvMode ?? "no_content";
	}
	/**
	* Return whether content (prompts, completions, system instructions, tool
	* definitions, tool calls, etc.) should be captured.
	*/
	shouldCaptureContent() {
		return this.getContentCaptureMode() !== "no_content";
	}
	/**
	* Start an LLM / GenAI inference invocation.
	*
	* The returned invocation owns its span: complete it with `stop()` or `fail()`.
	*/
	startInference(options) {
		return new require_inference.InferenceInvocation(this, options);
	}
	/**
	* Start an Embedding invocation.
	*
	* The returned invocation owns its span: complete it with `stop()` or `fail()`.
	*/
	startEmbedding(options) {
		return new require_embedding.EmbeddingInvocation(this, options);
	}
	/**
	* Start a Tool execution invocation.
	*
	* The returned invocation owns its span: complete it with `stop()` or `fail()`.
	*/
	startTool(options) {
		return new require_tool.ToolInvocation(this, options);
	}
	/**
	* Start an in-process Agent, Workflow, or Framework Entrypoint invocation
	* (`gen_ai.invoke_agent.internal`, `SpanKind.INTERNAL`).
	*
	* The returned invocation owns its span: complete it with `stop()` or `fail()`.
	*/
	startLocalAgent(options = {}) {
		return new require_agent.LocalAgentInvocation(this, options);
	}
	/**
	* Start a remote client Agent invocation (`gen_ai.client.invoke_agent`,
	* `SpanKind.CLIENT`).
	*
	* The returned invocation owns its span: complete it with `stop()` or `fail()`.
	*/
	startRemoteAgent(options) {
		return new require_agent.RemoteAgentInvocation(this, options);
	}
	/**
	* Wrap any async iterable stream with telemetry instrumentation.
	*/
	wrapAsyncStream(stream, options) {
		return require_stream.wrapAsyncStream(stream, options);
	}
	/**
	* Record the `gen_ai.client.operation.duration` metric for generic GenAI
	* client operations.
	*
	* Per semantic conventions, this metric SHOULD NOT be reported for inference,
	* embeddings, execute tool, invoke agent, or retrieval operations; use
	* {@link recordInferenceDuration}, {@link recordEmbeddingsDuration},
	* {@link recordExecuteToolDuration}, or {@link recordClientInvokeAgentDuration}
	* instead.
	*
	* @param durationSeconds - The duration of the operation, in seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the
	*   measurement. Pass the invocation's context explicitly, since the
	*   measurement is often recorded after the invocation's context is no
	*   longer active. Defaults to the currently active context.
	*/
	recordOperationDuration(durationSeconds, attributes, context) {
		this._operationDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.client.inference.duration` metric for a model inference operation.
	*
	* @param durationSeconds - The duration of the inference operation, in seconds.
	* @param attributes - Metric attributes, including `error.type` when the operation failed.
	* @param context - Context used to associate an exemplar with the measurement.
	*   Defaults to the currently active context.
	*/
	recordInferenceDuration(durationSeconds, attributes, context) {
		this._inferenceDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.client.embeddings.duration` metric for an embeddings operation.
	*
	* @param durationSeconds - The duration of the embeddings operation, in seconds.
	* @param attributes - Metric attributes, including `error.type` when the operation failed.
	* @param context - Context used to associate an exemplar with the measurement.
	*   Defaults to the currently active context.
	*/
	recordEmbeddingsDuration(durationSeconds, attributes, context) {
		this._embeddingsDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.client.embeddings.operation.input_tokens` metric for a
	* single embeddings operation.
	*
	* If `inputTokens` is `undefined`, a value of `0` is recorded per semantic
	* conventions. Negative counts are skipped.
	*
	* @param inputTokens - Input token count of the operation, or `undefined` if not reported.
	* @param attributes - Metric attributes, including `error.type` when the operation failed.
	* @param context - Context used to associate an exemplar with the measurement.
	*   Defaults to the currently active context.
	*/
	recordEmbeddingsTokenUsage(inputTokens, attributes, context) {
		const tokens = inputTokens ?? 0;
		if (tokens >= 0) this._embeddingsInputTokenOperationHistogram.record(tokens, attributes, context);
	}
	/**
	* Record the token usage metrics of a single inference operation.
	*
	* Call once per operation with its final usage. Input and output tokens are
	* recorded on both metric families defined by the semantic conventions:
	* - `gen_ai.client.inference.operation.*` histograms record the per-operation
	*   total, defaulting missing or `undefined` counts to `0` (negative counts
	*   are skipped).
	* - `gen_ai.client.inference.usage.*` counters record strictly positive
	*   (`> 0`) token counts only, per semantic conventions. The `input_tokens`,
	*   `output_tokens`, `cache_read.input_tokens`, and `cache_write.input_tokens`
	*   counters are split by `gen_ai.token.modality`, while
	*   `reasoning.output_tokens` is recorded without `gen_ai.token.modality`.
	*
	* Intended to be called by {@link InferenceInvocation} when the invocation
	* ends.
	*
	* @param usage - Token counts of the operation, or undefined if not reported.
	* @param attributes - Metric attributes, including `error.type` when the
	*   operation failed.
	* @param context - Context used to associate an exemplar with the
	*   measurement. Defaults to the currently active context.
	*/
	recordInferenceTokenUsage(usage, attributes, context) {
		const inputTokens = usage?.inputTokenCount ?? 0;
		if (inputTokens >= 0) this._inputTokenOperationHistogram.record(inputTokens, attributes, context);
		const outputTokens = usage?.outputTokenCount ?? 0;
		if (outputTokens >= 0) this._outputTokenOperationHistogram.record(outputTokens, attributes, context);
		const effectiveUsage = usage ? require_utils.inferMissingModalityCounts(usage) : void 0;
		const modalityUsage = effectiveUsage?.tokenUsageByModality;
		this.recordTokenUsageCounter(this._inputTokenUsageCounter, modalityUsage?.inputTokens, attributes, context);
		this.recordTokenUsageCounter(this._outputTokenUsageCounter, modalityUsage?.outputTokens, attributes, context);
		this.recordTokenUsageCounter(this._cacheReadInputTokenUsageCounter, modalityUsage?.cacheReadTokens, attributes, context);
		this.recordTokenUsageCounter(this._cacheWriteInputTokenUsageCounter, modalityUsage?.cacheWriteTokens, attributes, context);
		this.recordReasoningTokenUsage(effectiveUsage?.reasoningTokenCount, attributes, context);
	}
	/**
	* Record the `gen_ai.client.inference.time_to_first_chunk` metric for streaming responses.
	*
	* @param durationSeconds - Time elapsed until the first chunk, in seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the
	*   measurement. Defaults to the currently active context.
	*/
	recordTimeToFirstChunk(durationSeconds, attributes, context) {
		this._timeToFirstChunkHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.client.inference.time_per_output_chunk` metric for streaming responses.
	*
	* Called once per output chunk after the first, with the time elapsed since the
	* previous chunk.
	*
	* @param durationSeconds - Time elapsed between this chunk and the previous one, in
	*   seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the
	*   measurement. Defaults to the currently active context.
	*/
	recordTimePerOutputChunk(durationSeconds, attributes, context) {
		this._timePerOutputChunkHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.execute_tool.duration` metric for a single tool execution.
	*
	* @param durationSeconds - The duration of the tool execution, in seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the
	*   measurement. Pass the invocation's context explicitly, since the
	*   measurement is often recorded after the invocation's context is no
	*   longer active. Defaults to the currently active context.
	*/
	recordExecuteToolDuration(durationSeconds, attributes, context) {
		this._executeToolDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.invoke_agent.duration` metric for an in-process agent, workflow,
	* or framework entrypoint invocation.
	*
	* @param durationSeconds - The duration of the invocation, in seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the measurement.
	*/
	recordInvokeAgentDuration(durationSeconds, attributes, context) {
		this._invokeAgentDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record the `gen_ai.invoke_agent.inference_calls` metric for an in-process agent,
	* workflow, or framework entrypoint invocation.
	*
	* @param count - The number of inference calls made during the invocation.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the measurement.
	*/
	recordInvokeAgentInferenceCalls(count, attributes, context) {
		this._invokeAgentInferenceCallsHistogram.record(count, attributes, context);
	}
	/**
	* Record the `gen_ai.invoke_agent.tool_calls` metric for an in-process agent,
	* workflow, or framework entrypoint invocation.
	*
	* @param count - The number of tool calls made during the invocation.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the measurement.
	*/
	recordInvokeAgentToolCalls(count, attributes, context) {
		this._invokeAgentToolCallsHistogram.record(count, attributes, context);
	}
	/**
	* Record the `gen_ai.client.invoke_agent.duration` metric for a remote client agent
	* invocation.
	*
	* @param durationSeconds - The duration of the remote agent invocation, in seconds.
	* @param attributes - Metric attributes.
	* @param context - Context used to associate an exemplar with the measurement.
	*/
	recordClientInvokeAgentDuration(durationSeconds, attributes, context) {
		this._clientInvokeAgentDurationHistogram.record(durationSeconds, attributes, context);
	}
	/**
	* Record a token usage counter across reported modalities.
	*
	* Per semantic conventions, each usage counter measurement MUST be a known,
	* strictly positive (`> 0`) modality contribution; zero, negative, and
	* unreported counts are omitted.
	*/
	recordTokenUsageCounter(tokenCounter, counts, attributes, context) {
		if (!counts) return;
		for (const modality of ALL_TOKEN_MODALITIES) {
			const count = counts[modality];
			if (isPositiveTokenCount(count)) tokenCounter.add(count, {
				...attributes,
				[require_semconv.ATTR_GEN_AI_TOKEN_MODALITY]: modality
			}, context);
		}
	}
	/**
	* Record reasoning output token usage (`gen_ai.client.inference.usage.reasoning.output_tokens`).
	*
	* Per semantic conventions, reasoning token usage is not broken down by
	* `gen_ai.token.modality`, and each measurement MUST be strictly positive (`> 0`).
	*/
	recordReasoningTokenUsage(count, attributes, context) {
		if (isPositiveTokenCount(count)) this._reasoningOutputTokenUsageCounter.add(count, attributes, context);
	}
};
/**
* Return whether `value` is a strictly positive token count to record on a
* usage counter: counts `> 0` are recorded, while `0`, negative, and
* `undefined` values are omitted.
*/
function isPositiveTokenCount(value) {
	return value !== void 0 && value > 0;
}
exports.TelemetryHandler = TelemetryHandler;

//# sourceMappingURL=handler.cjs.map