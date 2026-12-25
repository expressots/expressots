import { FinishReason, InputMessages, LocalAgentInvocationOptions, OutputMessages, OutputType, RemoteAgentInvocationOptions, SystemInstructions, TokenUsageDetails, ToolDefinitions } from "../types.mjs";
import { TelemetryHandler } from "../handler.mjs";
import { BaseInvocation } from "./base.mjs";
import { Attributes, HrTime, SpanKind } from "@opentelemetry/api";
/**
 * Base class managing shared lifecycle and telemetry for GenAI Agent invocations.
 *
 * Concrete subclasses separate in-process executions ({@link LocalAgentInvocation},
 * `SpanKind.INTERNAL`) from remote hosted agent calls ({@link RemoteAgentInvocation},
 * `SpanKind.CLIENT`). Create instances via {@link TelemetryHandler.startLocalAgent}
 * and {@link TelemetryHandler.startRemoteAgent}.
 *
 * @experimental This class is experimental and subject to change.
 */
export declare abstract class AgentInvocation extends BaseInvocation {
  protected readonly _operationName: string;
  protected readonly _supportsModelAttributes: boolean;
  protected _agentName?: string;
  protected _requestModel?: string;
  private _finishReasons?;
  private _usage?;
  private _inputMessages?;
  private _outputMessages?;
  private _systemInstructions?;
  private _toolDefinitions?;
  protected constructor(handler: TelemetryHandler, options: LocalAgentInvocationOptions | RemoteAgentInvocationOptions, operationName: string, supportsModelAttributes: boolean, kind: SpanKind, initialAttributes: Attributes);
  /**
   * Set the human-readable name of the GenAI agent (`gen_ai.agent.name`) and update
   * the span name to `{gen_ai.operation.name} {gen_ai.agent.name}`.
   */
  setAgentName(name: string): this;
  /**
   * Set the free-form description of the GenAI agent (`gen_ai.agent.description`).
   */
  setAgentDescription(description: string): this;
  /**
   * Set the conversation / session / thread ID (`gen_ai.conversation.id`).
   */
  setConversationId(id: string): this;
  /**
   * Set the data source identifier (`gen_ai.data_source.id`).
   */
  setDataSourceId(id: string): this;
  /**
   * Set the content type requested or produced (`gen_ai.output.type`).
   */
  setOutputType(outputType: OutputType): this;
  /**
   * Set the requested model name (`gen_ai.request.model`).
   */
  setRequestModel(model: string): this;
  /**
   * Set finish reasons for the agent response (`gen_ai.response.finish_reasons`).
   *
   * Finalized onto `gen_ai.response.finish_reasons` when the invocation ends.
   */
  setFinishReasons(reasons: readonly FinishReason[]): this;
  /**
   * Record token usage details onto the agent span (`gen_ai.usage.*`).
   *
   * Populates span attributes only (does not record `gen_ai.client.inference.*`
   * token metrics, avoiding double-counting with child `InferenceInvocation` spans).
   * `cacheReadTokenCount`, `cacheWriteTokenCount`, and `tokenUsageByModality` apply
   * only to {@link RemoteAgentInvocation} (`SpanKind.CLIENT`) spans.
   *
   * May be called multiple times (e.g. when input and output counts arrive separately);
   * defined fields overwrite previously set values rather than summing across turns, and
   * the merged usage is finalized onto the span when the invocation ends.
   *
   * For in-process (`LocalAgentInvocation`) multi-agent runs where nested agents emit
   * their own `invoke_agent` spans (e.g. an agent invoked as a tool), prefer passing
   * only usage from this agent's own model calls when the framework distinguishes it,
   * so token counts are not double-counted across `invoke_agent` spans.
   */
  setUsage(usage: TokenUsageDetails): this;
  /**
   * Add input messages to the invocation (`gen_ai.input.messages`).
   *
   * May be called multiple times; messages are accumulated and serialized once when
   * the invocation ends.
   */
  addInputMessages(messages: InputMessages): this;
  /**
   * Add output messages to the invocation (`gen_ai.output.messages`).
   *
   * May be called multiple times; messages are accumulated and serialized once when
   * the invocation ends.
   */
  addOutputMessages(messages: OutputMessages): this;
  /**
   * Set system instructions (`gen_ai.system_instructions`), replacing any previously set value.
   *
   * Serialized once when the invocation ends.
   */
  setSystemInstructions(instructions: SystemInstructions): this;
  /**
   * Set tool definitions available to the agent (`gen_ai.tool.definitions`), replacing any previously set value.
   *
   * Governed by the active content capture mode: recorded on the span only when
   * span content capture is enabled. Serialized once when the invocation ends.
   */
  setToolDefinitions(definitions: ToolDefinitions): this;
  /**
   * Finalize finish reasons, token usage, and serialize content attributes
   * (tool definitions, system instructions, and messages) onto the span when
   * span content capture is enabled.
   */
  protected _onInvocationEnd(_endTime: HrTime, _errorType?: string): void;
  /**
   * Populate `gen_ai.response.finish_reasons` on the span, filling any expected
   * choice position that did not receive a finish reason with `'error'`.
   */
  private _setFinishReasonsAttribute;
  protected _setUsageAttributes(usage: TokenUsageDetails): void;
  protected _setTokenUsageAttributeIfNonNegative(key: string, tokenCount: number | undefined): void;
  protected _setTokenUsageAttributeIfPositive(key: string, tokenCount: number | undefined): void;
}
/**
 * Manages the lifecycle and telemetry of an in-process Agent, Workflow, or Framework
 * Entrypoint invocation (`gen_ai.invoke_agent.internal`, {@link SpanKind.INTERNAL}).
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class LocalAgentInvocation extends AgentInvocation {
  private _inferenceCalls?;
  private _toolCalls?;
  /**
   * Start an in-process agent invocation, creating and starting the underlying
   * `SpanKind.INTERNAL` span.
   *
   * @param handler Handler providing the tracer, meter, and completion hooks.
   * @param options Agent details, parent context, and initial attributes.
   */
  constructor(handler: TelemetryHandler, options?: LocalAgentInvocationOptions);
  /**
   * Set the total number of inference (model) calls made during this in-process agent invocation.
   *
   * Recorded on the `gen_ai.invoke_agent.inference_calls` histogram when the invocation ends.
   */
  setInferenceCalls(count: number): this;
  /**
   * Increment the number of inference (model) calls made during this in-process agent invocation.
   *
   * Recorded on the `gen_ai.invoke_agent.inference_calls` histogram when the invocation ends.
   */
  recordInferenceCall(count?: number): this;
  /**
   * Set the total number of tool calls made during this in-process agent invocation.
   *
   * Recorded on the `gen_ai.invoke_agent.tool_calls` histogram when the invocation ends.
   */
  setToolCalls(count: number): this;
  /**
   * Increment the number of tool calls made during this in-process agent invocation.
   *
   * Recorded on the `gen_ai.invoke_agent.tool_calls` histogram when the invocation ends.
   */
  recordToolCall(count?: number): this;
  /**
   * Semantic convention dimensions for `gen_ai.invoke_agent.duration`.
   */
  protected _getSemconvMetricAttributes(): Attributes;
  /**
   * Build metric attributes for `gen_ai.invoke_agent.inference_calls` and
   * `gen_ai.invoke_agent.tool_calls`, which define `gen_ai.operation.name` and
   * `gen_ai.agent.name` as dimensions (without `gen_ai.request.model` or `error.type`).
   */
  private _getCallCountMetricAttributes;
  protected _recordMetrics(durationSec: number, errorType?: string): void;
}
/**
 * Manages the lifecycle and telemetry of a remote client Agent invocation
 * (`gen_ai.client.invoke_agent`, {@link SpanKind.CLIENT}).
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class RemoteAgentInvocation extends AgentInvocation {
  private readonly _providerName;
  private readonly _serverAddress?;
  private readonly _serverPort?;
  /**
   * Start a remote client agent invocation, creating and starting the underlying
   * `SpanKind.CLIENT` span.
   *
   * @param handler Handler providing the tracer, meter, and completion hooks.
   * @param options Remote agent details, provider name, parent context, and initial attributes.
   */
  constructor(handler: TelemetryHandler, options: RemoteAgentInvocationOptions);
  /**
   * Set the unique identifier of the GenAI agent (`gen_ai.agent.id`).
   */
  setAgentId(id: string): this;
  /**
   * Set the version of the GenAI agent (`gen_ai.agent.version`).
   */
  setAgentVersion(version: string): this;
  /**
   * Set the unique identifier of the previous response (`gen_ai.request.previous_response.id`).
   */
  setPreviousResponseId(id: string): this;
  /**
   * Set the request streaming attribute to true (`gen_ai.request.stream`).
   */
  setStreaming(): this;
  /**
   * Semantic convention dimensions for `gen_ai.client.invoke_agent.duration`.
   */
  protected _getSemconvMetricAttributes(): Attributes;
  protected _recordMetrics(durationSec: number, errorType?: string): void;
  protected _setUsageAttributes(usage: TokenUsageDetails): void;
}
//# sourceMappingURL=agent.d.mts.map