import { Logger, LoggerOptions, LoggerProvider as LoggerProvider$1 } from "@opentelemetry/api";
import { ForceFlushOptions, LoggerProviderOptions } from "./types.cjs";
export declare class LoggerProvider implements LoggerProvider$1 {
  private _shutdownOnce;
  private readonly _sharedState;
  constructor(config?: LoggerProviderOptions);
  /**
   * Get a logger with the configuration of the LoggerProvider.
   */
  getLogger(name: string, version?: string, options?: LoggerOptions): Logger;
  /**
   * Notifies all registered LogRecordProcessor to flush any buffered data.
   *
   * Returns a promise which is resolved when all flushes are complete.
   */
  forceFlush(options?: ForceFlushOptions): Promise<void>;
  /**
   * Flush all buffered data and shut down the LoggerProvider and all registered
   * LogRecordProcessor.
   *
   * Returns a promise which is resolved when all flushes are complete.
   */
  shutdown(): Promise<void>;
  private _shutdown;
}
//# sourceMappingURL=LoggerProvider.d.cts.map