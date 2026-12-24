import { InstrumentationConfig } from "@opentelemetry/instrumentation";
import { Attributes } from "@opentelemetry/api";
export interface RuntimeNodeInstrumentationConfig extends InstrumentationConfig {
  monitoringPrecision?: number;
  /**
   * Capture uncaught exceptions via process 'uncaughtExceptionMonitor' event.
   * Disabled by default.
   * @experimental
   */
  captureUncaughtException?: boolean;
  /**
   * Add custom attributes to the emitted exception log records.
   * @experimental
   */
  applyCustomExceptionAttributes?: (error: unknown, eventType: 'uncaughtException') => Attributes;
}
//# sourceMappingURL=types.d.cts.map