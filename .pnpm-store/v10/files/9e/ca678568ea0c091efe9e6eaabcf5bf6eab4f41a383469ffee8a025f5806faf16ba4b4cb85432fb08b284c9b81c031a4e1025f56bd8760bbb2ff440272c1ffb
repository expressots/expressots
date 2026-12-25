import { OpenAIInstrumentationConfig } from "./types.cjs";
import { MeterProvider, TracerProvider } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class OpenAIInstrumentation extends InstrumentationBase<OpenAIInstrumentationConfig> {
  private _telemetryHandler?;
  private _tracerProvider?;
  private _meterProvider?;
  constructor(config?: OpenAIInstrumentationConfig);
  setConfig(config?: OpenAIInstrumentationConfig): void;
  setTracerProvider(provider: TracerProvider): void;
  setMeterProvider(provider: MeterProvider): void;
  private _getTelemetryHandler;
  protected init(): InstrumentationNodeModuleDefinition[];
  private _failInvocation;
  private _observeResponse;
  private _attachStreamTelemetry;
  private _getPatchedChatCompletionsCreate;
  private _startChatCompletionsInvocation;
  private _onChatCompletionsCreateResult;
  private _getPatchedEmbeddingsCreate;
  private _startEmbeddingsInvocation;
  private _onEmbeddingsCreateResult;
  private _getPatchedResponsesCreate;
  private _startResponsesInvocation;
  private _createResponsesStreamHooks;
  private _applyResponsesMetadataAndContent;
  private _onResponsesCreateResult;
}
//# sourceMappingURL=instrumentation.d.cts.map