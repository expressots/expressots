"use strict";
const require_semconv = require("./semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/metrics.ts
/**
* Standard explicit bucket boundaries for GenAI operation duration (in seconds).
*
* @experimental
*/
const GENAI_OPERATION_DURATION_BUCKETS = [
	.01,
	.025,
	.05,
	.1,
	.25,
	.5,
	1,
	2.5,
	5,
	10,
	30,
	60
];
/**
* Standard explicit bucket boundaries for GenAI token usage.
*
* @experimental
*/
const GENAI_TOKEN_USAGE_BUCKETS = [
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
];
/**
* Standard explicit bucket boundaries for GenAI client time to first chunk (in seconds).
*
* @experimental
*/
const GENAI_TIME_TO_FIRST_CHUNK_BUCKETS = [
	.01,
	.025,
	.05,
	.1,
	.25,
	.5,
	1,
	2.5,
	5,
	10,
	30,
	60
];
/**
* Standard explicit bucket boundaries for GenAI time per output chunk (in seconds).
*
* @experimental
*/
const GENAI_TIME_PER_OUTPUT_CHUNK_BUCKETS = [
	.01,
	.025,
	.05,
	.1,
	.25,
	.5,
	1,
	2.5,
	5,
	10,
	30,
	60
];
/**
* Standard explicit bucket boundaries for GenAI agent invocation duration (in seconds).
*
* Used by both `gen_ai.invoke_agent.duration` and `gen_ai.client.invoke_agent.duration`.
*
* @experimental
*/
const GENAI_INVOKE_AGENT_DURATION_BUCKETS = [
	.1,
	.25,
	.5,
	1,
	2.5,
	5,
	10,
	30,
	60,
	120,
	300,
	600,
	1800,
	3600,
	7200,
	21600,
	43200,
	86400
];
/**
* Standard explicit bucket boundaries for GenAI agent inference and tool call counts.
*
* @experimental
*/
const GENAI_INVOKE_AGENT_CALLS_BUCKETS = [
	1,
	2,
	4,
	8,
	16,
	32,
	64,
	128
];
/**
* Create standard `gen_ai.client.operation.duration` histogram.
*
* Per semantic conventions, this metric SHOULD NOT be reported for inference,
* embeddings, execute tool, invoke agent, or retrieval operations; use the
* operation-specific duration histogram instead.
*
* @experimental
*/
function createDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_OPERATION_DURATION, {
		description: "GenAI operation duration.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_OPERATION_DURATION_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.inference.duration` histogram.
*
* @experimental
*/
function createInferenceDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_DURATION, {
		description: "GenAI client inference operation duration.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_OPERATION_DURATION_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.embeddings.duration` histogram.
*
* @experimental
*/
function createEmbeddingsDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_EMBEDDINGS_DURATION, {
		description: "GenAI client embeddings operation duration.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_OPERATION_DURATION_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.embeddings.operation.input_tokens` histogram.
*
* @experimental
*/
function createEmbeddingsInputTokenOperationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_EMBEDDINGS_OPERATION_INPUT_TOKENS, {
		description: "The number of input tokens used per embeddings operation.",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT,
		advice: { explicitBucketBoundaries: GENAI_TOKEN_USAGE_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.inference.operation.input_tokens` histogram.
*
* @experimental
*/
function createInputTokenOperationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_INPUT_TOKENS, {
		description: "Number of input tokens used per inference operation",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT,
		advice: { explicitBucketBoundaries: GENAI_TOKEN_USAGE_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.inference.operation.output_tokens` histogram.
*
* @experimental
*/
function createOutputTokenOperationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_OUTPUT_TOKENS, {
		description: "Number of output tokens used per inference operation",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT,
		advice: { explicitBucketBoundaries: GENAI_TOKEN_USAGE_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.inference.usage.input_tokens` counter.
*
* @experimental
*/
function createInputTokenUsageCounter(meter) {
	return meter.createCounter(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_INPUT_TOKENS, {
		description: "The number of input (prompt) tokens used, including cached tokens.",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT
	});
}
/**
* Create standard `gen_ai.client.inference.usage.output_tokens` counter.
*
* @experimental
*/
function createOutputTokenUsageCounter(meter) {
	return meter.createCounter(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_OUTPUT_TOKENS, {
		description: "The number of output (completion) tokens used, including reasoning tokens.",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT
	});
}
/**
* Create standard `gen_ai.client.inference.usage.cache_read.input_tokens` counter.
*
* @experimental
*/
function createCacheReadInputTokenUsageCounter(meter) {
	return meter.createCounter(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_READ_INPUT_TOKENS, {
		description: "The number of input tokens served from a provider-managed cache.",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT
	});
}
/**
* Create standard `gen_ai.client.inference.usage.cache_write.input_tokens` counter.
*
* @experimental
*/
function createCacheWriteInputTokenUsageCounter(meter) {
	return meter.createCounter(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_WRITE_INPUT_TOKENS, {
		description: "The number of input tokens written to a provider-managed cache.",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT
	});
}
/**
* Create standard `gen_ai.client.inference.usage.reasoning.output_tokens` counter.
*
* @experimental
*/
function createReasoningOutputTokenUsageCounter(meter) {
	return meter.createCounter(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_REASONING_OUTPUT_TOKENS, {
		description: "The number of output tokens used for reasoning (e.g. chain-of-thought, extended thinking).",
		unit: "{token}",
		valueType: _opentelemetry_api.ValueType.INT
	});
}
/**
* Create standard `gen_ai.client.inference.time_to_first_chunk` histogram.
*
* @experimental
*/
function createTimeToFirstChunkHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_TIME_TO_FIRST_CHUNK, {
		description: "Time from the start of a logical inference operation to the first chunk in its streaming response.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_TIME_TO_FIRST_CHUNK_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.inference.time_per_output_chunk` histogram.
*
* @experimental
*/
function createTimePerOutputChunkHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INFERENCE_TIME_PER_OUTPUT_CHUNK, {
		description: "Time per output chunk, recorded for each chunk received after the first one, measured as the time elapsed from the end of the previous chunk to the end of the current chunk.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_TIME_PER_OUTPUT_CHUNK_BUCKETS }
	});
}
/**
* Create standard `gen_ai.execute_tool.duration` histogram.
*
* @experimental
*/
function createExecuteToolDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_EXECUTE_TOOL_DURATION, {
		description: "The duration of a single tool execution.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_OPERATION_DURATION_BUCKETS }
	});
}
/**
* Create standard `gen_ai.invoke_agent.duration` histogram.
*
* @experimental
*/
function createInvokeAgentDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_INVOKE_AGENT_DURATION, {
		description: "The end-to-end duration of a single in-process agent, workflow, or framework entrypoint invocation, from the moment the invocation starts until it emits the last chunk of its final response or terminates with an error.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_INVOKE_AGENT_DURATION_BUCKETS }
	});
}
/**
* Create standard `gen_ai.invoke_agent.inference_calls` histogram.
*
* @experimental
*/
function createInvokeAgentInferenceCallsHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_INVOKE_AGENT_INFERENCE_CALLS, {
		description: "The number of inference (model) calls a GenAI agent, workflow, or framework entrypoint makes during a single invocation.",
		unit: "{inference_call}",
		valueType: _opentelemetry_api.ValueType.INT,
		advice: { explicitBucketBoundaries: GENAI_INVOKE_AGENT_CALLS_BUCKETS }
	});
}
/**
* Create standard `gen_ai.invoke_agent.tool_calls` histogram.
*
* @experimental
*/
function createInvokeAgentToolCallsHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_INVOKE_AGENT_TOOL_CALLS, {
		description: "The number of tool calls a GenAI agent, workflow, or framework entrypoint makes during a single invocation.",
		unit: "{tool_call}",
		valueType: _opentelemetry_api.ValueType.INT,
		advice: { explicitBucketBoundaries: GENAI_INVOKE_AGENT_CALLS_BUCKETS }
	});
}
/**
* Create standard `gen_ai.client.invoke_agent.duration` histogram.
*
* @experimental
*/
function createClientInvokeAgentDurationHistogram(meter) {
	return meter.createHistogram(require_semconv.METRIC_GEN_AI_CLIENT_INVOKE_AGENT_DURATION, {
		description: "GenAI client invoke agent operation duration.",
		unit: "s",
		advice: { explicitBucketBoundaries: GENAI_INVOKE_AGENT_DURATION_BUCKETS }
	});
}
exports.createCacheReadInputTokenUsageCounter = createCacheReadInputTokenUsageCounter;
exports.createCacheWriteInputTokenUsageCounter = createCacheWriteInputTokenUsageCounter;
exports.createClientInvokeAgentDurationHistogram = createClientInvokeAgentDurationHistogram;
exports.createDurationHistogram = createDurationHistogram;
exports.createEmbeddingsDurationHistogram = createEmbeddingsDurationHistogram;
exports.createEmbeddingsInputTokenOperationHistogram = createEmbeddingsInputTokenOperationHistogram;
exports.createExecuteToolDurationHistogram = createExecuteToolDurationHistogram;
exports.createInferenceDurationHistogram = createInferenceDurationHistogram;
exports.createInputTokenOperationHistogram = createInputTokenOperationHistogram;
exports.createInputTokenUsageCounter = createInputTokenUsageCounter;
exports.createInvokeAgentDurationHistogram = createInvokeAgentDurationHistogram;
exports.createInvokeAgentInferenceCallsHistogram = createInvokeAgentInferenceCallsHistogram;
exports.createInvokeAgentToolCallsHistogram = createInvokeAgentToolCallsHistogram;
exports.createOutputTokenOperationHistogram = createOutputTokenOperationHistogram;
exports.createOutputTokenUsageCounter = createOutputTokenUsageCounter;
exports.createReasoningOutputTokenUsageCounter = createReasoningOutputTokenUsageCounter;
exports.createTimePerOutputChunkHistogram = createTimePerOutputChunkHistogram;
exports.createTimeToFirstChunkHistogram = createTimeToFirstChunkHistogram;

//# sourceMappingURL=metrics.cjs.map