import { EmbeddingInvocationOptions } from "../types.cjs";
import { TelemetryHandler } from "../handler.cjs";
import { BaseInvocation } from "./base.cjs";
import { Attributes, HrTime } from "@opentelemetry/api";
/**
 * Manages the lifecycle and telemetry of an Embedding operation.
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class EmbeddingInvocation extends BaseInvocation {
  private readonly _providerName;
  private readonly _operationName;
  private readonly _requestModel?;
  private readonly _serverAddress?;
  private readonly _serverPort?;
  private _usageInputTokens?;
  private _responseModel?;
  /**
   * Start an embedding invocation, creating and starting the underlying span.
   *
   * @param handler Handler providing the tracer, meter, and completion hooks.
   * @param options Request details, parent context, and initial attributes.
   */
  constructor(handler: TelemetryHandler, options: EmbeddingInvocationOptions);
  setResponseModel(model: string): this;
  setDimensionCount(count: number): this;
  setEncodingFormats(formats: string[]): this;
  /**
   * Semantic convention dimensions shared by all metrics recorded for this invocation.
   *
   * Caller-supplied metric attributes override these; see
   * {@link BaseInvocation._getMetricAttributes}.
   */
  protected _getSemconvMetricAttributes(): Attributes;
  protected _onInvocationEnd(_endTime: HrTime, _errorType?: string): void;
  /**
   * Record token usage.
   *
   * Only input token usage is supported for embedding invocations. The
   * `gen_ai.usage.input_tokens` attribute is recorded on the span and the
   * `gen_ai.client.embeddings.operation.input_tokens` metric is recorded when
   * the invocation ends.
   *
   * @param usageInputTokens - The number of input tokens used.
   */
  setUsage(usageInputTokens: number): this;
  protected _recordMetrics(durationSec: number, errorType?: string): void;
}
//# sourceMappingURL=embedding.d.cts.map