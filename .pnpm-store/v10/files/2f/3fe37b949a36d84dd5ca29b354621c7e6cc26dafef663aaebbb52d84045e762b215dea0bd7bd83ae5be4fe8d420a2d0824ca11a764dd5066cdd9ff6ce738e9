import { FinishReason, InferenceInvocationOptions, InputMessages, OutputMessages, SystemInstructions, TokenUsageDetails } from "../types.cjs";
import { TelemetryHandler } from "../handler.cjs";
import { BaseInvocation } from "./base.cjs";
import { Attributes, HrTime, TimeInput } from "@opentelemetry/api";
/**
 * Manages the lifecycle and telemetry of an LLM / GenAI inference operation.
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class InferenceInvocation extends BaseInvocation {
  private readonly _providerName;
  private readonly _operationName;
  private readonly _requestModel?;
  private readonly _serverAddress?;
  private readonly _serverPort?;
  private _isStreaming;
  private _responseModel?;
  private _finishReasons?;
  private _usage?;
  private _inputMessages?;
  private _outputMessages?;
  private _systemInstructions?;
  private _lastChunkTime?;
  /**
   * Start an inference invocation, creating and starting the underlying span.
   *
   * @param handler Handler providing the tracer, meter, and completion hooks.
   * @param options Request details, parent context, and initial attributes.
   */
  constructor(handler: TelemetryHandler, options: InferenceInvocationOptions);
  /**
   * Set the request streaming attribute to true.
   *
   * This is a convenience method for the case when the user is streaming the response.
   */
  setStreaming(): this;
  /**
   * Set the model name that produced the response.
   */
  setResponseModel(model: string): this;
  /**
   * Set the response identifier.
   */
  setResponseId(id: string): this;
  /**
   * Set finish reasons for the response choices.
   *
   * Finalized onto `gen_ai.response.finish_reasons` when the invocation ends. Any
   * expected choice position whose finish reason was not received (`''`, or omitted
   * when fewer reasons than expected choices are supplied) is reported as `'error'`.
   */
  setFinishReasons(reasons: readonly FinishReason[]): this;
  /**
   * Record token usage details.
   *
   * May be called multiple times (e.g. when a streaming provider reports input
   * and output tokens in separate events). Only fields that are defined in
   * `usage` are updated; previously recorded values for other fields are kept.
   * Nested `tokenUsageByModality` fields are merged incrementally.
   * The span attributes and the token usage metrics are both derived from the
   * merged usage once, when the invocation ends, so they always agree.
   *
   * Note (applied to the merged usage when the invocation ends):
   * - If `tokenUsageByModality` is provided, any missing modality token counts
   *   are inferred using the total counts (if available) and attributed to the
   *   modality 'unknown'.
   * - If fields are already defined, they are not modified.
   *
   * @param usage - Token usage details reported by the provider.
   */
  setUsage(usage: TokenUsageDetails): this;
  /**
   * Add input messages to the invocation.
   *
   * May be called multiple times; messages are accumulated and serialized once when
   * the invocation ends.
   */
  addInputMessages(messages: InputMessages): this;
  /**
   * Add output messages to the invocation.
   *
   * May be called multiple times; messages are accumulated and serialized once when
   * the invocation ends.
   */
  addOutputMessages(messages: OutputMessages): this;
  /**
   * Set system instructions, replacing any previously set value.
   *
   * Serialized once when the invocation ends.
   */
  setSystemInstructions(instructions: SystemInstructions): this;
  /**
   * Record one streamed output chunk arriving.
   *
   * The first call marks the request as streaming and records time-to-first-chunk
   * (measured from the invocation start); each later call records the gap since the
   * previous chunk as time-per-output-chunk. Calls after the invocation has ended are
   * ignored.
   *
   * @param chunkTime - Time when the chunk arrived, or `undefined` to use the current time.
   */
  recordStreamChunk(chunkTime?: TimeInput): this;
  /**
   * Semantic convention dimensions shared by all metrics recorded for this invocation.
   *
   * Caller-supplied metric attributes override these; see
   * {@link BaseInvocation._getMetricAttributes}.
   */
  protected _getSemconvMetricAttributes(): Attributes;
  protected _recordMetrics(durationSec: number, errorType?: string): void;
  /**
   * Finalize finish reasons, token usage, and serialize the invocation's content
   * onto the span.
   *
   * Token usage is finalized here (before `_recordMetrics` runs) so that the
   * span attributes and the token metrics are derived from the same merged usage.
   *
   * All content, including content supplied at start, is serialized once here rather
   * than on every `add*` / `set*` call, since messages may be added repeatedly and
   * only the final value is exported.
   */
  protected _onInvocationEnd(_endTime: HrTime, errorType?: string): void;
  /**
   * Populate `gen_ai.response.finish_reasons` on the span, filling any expected
   * choice position that did not receive a finish reason with `'error'`.
   */
  private _setFinishReasonsAttribute;
  /**
   * Set the `gen_ai.usage.*` span attributes for every field defined in `usage`.
   *
   * An explicitly reported `0` is recorded on {@link ATTR_GEN_AI_USAGE_INPUT_TOKENS}
   * and {@link ATTR_GEN_AI_USAGE_OUTPUT_TOKENS}. An explicitly reported count of `0`
   * is not recorded on {@link ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS},
   * {@link ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS}, or
   * {@link ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS}.
   * `undefined` or negative values are never recorded.
   */
  private setUsageAttributes;
  private setTokenUsageAttributeIfPositiveZeroInclusive;
  private setTokenUsageAttributeIfPositive;
}
//# sourceMappingURL=inference.d.cts.map