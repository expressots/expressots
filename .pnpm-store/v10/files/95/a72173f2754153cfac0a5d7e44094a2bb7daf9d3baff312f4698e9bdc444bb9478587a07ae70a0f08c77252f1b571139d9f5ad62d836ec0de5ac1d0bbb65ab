import { ToolInvocationOptions } from "../types.mjs";
import { TelemetryHandler } from "../handler.mjs";
import { BaseInvocation } from "./base.mjs";
import { Attributes, HrTime } from "@opentelemetry/api";
/**
 * Manages the lifecycle and telemetry of a Tool execution.
 *
 * @experimental This class is experimental and subject to change.
 */
export declare class ToolInvocation extends BaseInvocation {
  private readonly _toolName;
  private readonly _toolType?;
  private readonly _agentName?;
  private _result?;
  /**
   * Start a tool execution invocation, creating and starting the underlying span.
   *
   * Tool executions run in-process, so the span is created with {@link SpanKind.INTERNAL}.
   *
   * @param handler Handler providing the tracer, meter, and completion hooks.
   * @param options Tool details, parent context, and initial attributes.
   */
  constructor(handler: TelemetryHandler, options: ToolInvocationOptions);
  /**
   * Record the value returned by the tool call (`gen_ai.tool.call.result`).
   *
   * Per the semantic conventions this attribute describes the result of a *successful*
   * execution, so it should not be called on the error path; report failures with
   * {@link fail} instead.
   */
  setResult(result: unknown): this;
  /**
   * Semantic convention dimensions for `gen_ai.execute_tool.duration`:
   * `gen_ai.tool.name` (required) and `gen_ai.agent.name` / `gen_ai.tool.type` when
   * known. Caller-supplied metric attributes override these; see
   * {@link BaseInvocation._getMetricAttributes}.
   */
  protected _getSemconvMetricAttributes(): Attributes;
  /**
   * Record `gen_ai.execute_tool.duration`, with `error.type` on failure.
   */
  protected _recordMetrics(durationSec: number, errorType?: string): void;
  /**
   * Hook for subclasses to emit invocation specific telemetry.
   */
  protected _onInvocationEnd(_endTime: HrTime, _errorType?: string): void;
}
//# sourceMappingURL=tool.d.mts.map