import { LocalAgentInvocation, RemoteAgentInvocation } from "./invocations/agent.cjs";
import { EmbeddingInvocation } from "./invocations/embedding.cjs";
import { InferenceInvocation } from "./invocations/inference.cjs";
import { ToolInvocation } from "./invocations/tool.cjs";
import { AsyncStream, AsyncStreamWrapperOptions } from "./stream.cjs";
import { ContentCaptureMode, EmbeddingInvocationOptions, GenAIInstrumentationConfig, InferenceInvocationOptions, LocalAgentInvocationOptions, RemoteAgentInvocationOptions, TokenUsageDetails, ToolInvocationOptions } from "./types.cjs";
import { Attributes, Context, DiagLogger, Meter, MeterProvider, Tracer, TracerProvider } from "@opentelemetry/api";
/**
 * Options for initializing a TelemetryHandler.
 *
 * @experimental This interface is experimental and subject to change.
 */
export interface TelemetryHandlerOptions {
  /**
   * Name of the instrumentation emitting the telemetry, used as the OpenTelemetry
   * instrumentation scope name (e.g. `'@opentelemetry/instrumentation-openai'`).
   *
   * Required so that telemetry is always attributable to the instrumentation that
   * produced it rather than to this shared utility package.
   */
  instrumentationName: string;
  /**
   * Version of the instrumentation emitting the telemetry, used as the OpenTelemetry
   * instrumentation scope version.
   */
  instrumentationVersion: string;
  /** TracerProvider instance used to create the tracer. If not provided, standard global tracer provider is used. */
  tracerProvider?: TracerProvider;
  /** MeterProvider instance used to create the meter. If not provided, standard global meter provider is used. */
  meterProvider?: MeterProvider;
  /** Diagnostic logger. */
  diag?: DiagLogger;
  /** Instrumentation configuration. */
  config?: GenAIInstrumentationConfig;
}
/**
 * Central lifecycle handler and façade for GenAI telemetry collection.
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class TelemetryHandler {
  private _tracer;
  private _meter;
  private _diag;
  private readonly _configContentCaptureMode;
  private _hasEvaluatedEnv;
  private _lastEnvVal;
  private _cachedEnvMode;
  private readonly _operationDurationHistogram;
  private readonly _inferenceDurationHistogram;
  private readonly _embeddingsDurationHistogram;
  private readonly _embeddingsInputTokenOperationHistogram;
  private readonly _inputTokenOperationHistogram;
  private readonly _outputTokenOperationHistogram;
  private readonly _inputTokenUsageCounter;
  private readonly _outputTokenUsageCounter;
  private readonly _cacheReadInputTokenUsageCounter;
  private readonly _cacheWriteInputTokenUsageCounter;
  private readonly _reasoningOutputTokenUsageCounter;
  private readonly _timeToFirstChunkHistogram;
  private readonly _timePerOutputChunkHistogram;
  private readonly _executeToolDurationHistogram;
  private readonly _invokeAgentDurationHistogram;
  private readonly _invokeAgentInferenceCallsHistogram;
  private readonly _invokeAgentToolCallsHistogram;
  private readonly _clientInvokeAgentDurationHistogram;
  constructor(options: TelemetryHandlerOptions);
  /**
   * Return the Tracer instance.
   */
  getTracer(): Tracer;
  /**
   * Return the Meter instance.
   */
  getMeter(): Meter;
  /**
   * Return the DiagLogger instance.
   */
  getDiag(): DiagLogger;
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
  getContentCaptureMode(): ContentCaptureMode;
  /**
   * Return whether content (prompts, completions, system instructions, tool
   * definitions, tool calls, etc.) should be captured.
   */
  shouldCaptureContent(): boolean;
  /**
   * Start an LLM / GenAI inference invocation.
   *
   * The returned invocation owns its span: complete it with `stop()` or `fail()`.
   */
  startInference(options: InferenceInvocationOptions): InferenceInvocation;
  /**
   * Start an Embedding invocation.
   *
   * The returned invocation owns its span: complete it with `stop()` or `fail()`.
   */
  startEmbedding(options: EmbeddingInvocationOptions): EmbeddingInvocation;
  /**
   * Start a Tool execution invocation.
   *
   * The returned invocation owns its span: complete it with `stop()` or `fail()`.
   */
  startTool(options: ToolInvocationOptions): ToolInvocation;
  /**
   * Start an in-process Agent, Workflow, or Framework Entrypoint invocation
   * (`gen_ai.invoke_agent.internal`, `SpanKind.INTERNAL`).
   *
   * The returned invocation owns its span: complete it with `stop()` or `fail()`.
   */
  startLocalAgent(options?: LocalAgentInvocationOptions): LocalAgentInvocation;
  /**
   * Start a remote client Agent invocation (`gen_ai.client.invoke_agent`,
   * `SpanKind.CLIENT`).
   *
   * The returned invocation owns its span: complete it with `stop()` or `fail()`.
   */
  startRemoteAgent(options: RemoteAgentInvocationOptions): RemoteAgentInvocation;
  /**
   * Wrap any async iterable stream with telemetry instrumentation.
   */
  wrapAsyncStream<TStream extends AsyncStream<TChunk>, TChunk = TStream extends AsyncIterable<infer C> ? C : unknown>(stream: TStream, options: AsyncStreamWrapperOptions<TChunk>): TStream;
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
  recordOperationDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.client.inference.duration` metric for a model inference operation.
   *
   * @param durationSeconds - The duration of the inference operation, in seconds.
   * @param attributes - Metric attributes, including `error.type` when the operation failed.
   * @param context - Context used to associate an exemplar with the measurement.
   *   Defaults to the currently active context.
   */
  recordInferenceDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.client.embeddings.duration` metric for an embeddings operation.
   *
   * @param durationSeconds - The duration of the embeddings operation, in seconds.
   * @param attributes - Metric attributes, including `error.type` when the operation failed.
   * @param context - Context used to associate an exemplar with the measurement.
   *   Defaults to the currently active context.
   */
  recordEmbeddingsDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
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
  recordEmbeddingsTokenUsage(inputTokens: number | undefined, attributes?: Attributes, context?: Context): void;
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
  recordInferenceTokenUsage(usage: TokenUsageDetails | undefined, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.client.inference.time_to_first_chunk` metric for streaming responses.
   *
   * @param durationSeconds - Time elapsed until the first chunk, in seconds.
   * @param attributes - Metric attributes.
   * @param context - Context used to associate an exemplar with the
   *   measurement. Defaults to the currently active context.
   */
  recordTimeToFirstChunk(durationSeconds: number, attributes?: Attributes, context?: Context): void;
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
  recordTimePerOutputChunk(durationSeconds: number, attributes?: Attributes, context?: Context): void;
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
  recordExecuteToolDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.invoke_agent.duration` metric for an in-process agent, workflow,
   * or framework entrypoint invocation.
   *
   * @param durationSeconds - The duration of the invocation, in seconds.
   * @param attributes - Metric attributes.
   * @param context - Context used to associate an exemplar with the measurement.
   */
  recordInvokeAgentDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.invoke_agent.inference_calls` metric for an in-process agent,
   * workflow, or framework entrypoint invocation.
   *
   * @param count - The number of inference calls made during the invocation.
   * @param attributes - Metric attributes.
   * @param context - Context used to associate an exemplar with the measurement.
   */
  recordInvokeAgentInferenceCalls(count: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.invoke_agent.tool_calls` metric for an in-process agent,
   * workflow, or framework entrypoint invocation.
   *
   * @param count - The number of tool calls made during the invocation.
   * @param attributes - Metric attributes.
   * @param context - Context used to associate an exemplar with the measurement.
   */
  recordInvokeAgentToolCalls(count: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record the `gen_ai.client.invoke_agent.duration` metric for a remote client agent
   * invocation.
   *
   * @param durationSeconds - The duration of the remote agent invocation, in seconds.
   * @param attributes - Metric attributes.
   * @param context - Context used to associate an exemplar with the measurement.
   */
  recordClientInvokeAgentDuration(durationSeconds: number, attributes?: Attributes, context?: Context): void;
  /**
   * Record a token usage counter across reported modalities.
   *
   * Per semantic conventions, each usage counter measurement MUST be a known,
   * strictly positive (`> 0`) modality contribution; zero, negative, and
   * unreported counts are omitted.
   */
  private recordTokenUsageCounter;
  /**
   * Record reasoning output token usage (`gen_ai.client.inference.usage.reasoning.output_tokens`).
   *
   * Per semantic conventions, reasoning token usage is not broken down by
   * `gen_ai.token.modality`, and each measurement MUST be strictly positive (`> 0`).
   */
  private recordReasoningTokenUsage;
}
//# sourceMappingURL=handler.d.cts.map