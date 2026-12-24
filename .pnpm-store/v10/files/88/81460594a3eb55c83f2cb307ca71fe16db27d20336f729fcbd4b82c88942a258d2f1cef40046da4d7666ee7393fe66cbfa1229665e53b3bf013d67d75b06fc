import { RuntimeNodeInstrumentationConfig } from "./types.cjs";
import { InstrumentationBase } from "@opentelemetry/instrumentation";
import { LoggerProvider } from "@opentelemetry/api";
export declare class RuntimeNodeInstrumentation extends InstrumentationBase<RuntimeNodeInstrumentationConfig> {
  private readonly _collectors;
  private _loggerProvider?;
  private _onUncaughtExceptionHandler?;
  constructor(config?: RuntimeNodeInstrumentationConfig);
  _updateMetricInstruments(): void;
  init(): void;
  enable(): void;
  disable(): void;
  setLoggerProvider(loggerProvider: LoggerProvider): void;
  private _registerExceptionHandlers;
  private _unregisterExceptionHandlers;
  private _handleUncaughtException;
  private _emitExceptionLog;
  private _forceFlushLogs;
}
//# sourceMappingURL=instrumentation.d.cts.map