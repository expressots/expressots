import { LogRecordProcessor } from "../LogRecordProcessor.mjs";
import { ReadWriteLogRecord } from "./ReadWriteLogRecord.mjs";
import { Context } from "@opentelemetry/api";
import { SimpleLogRecordProcessorOptions } from "../types.mjs";
/**
 * An implementation of the {@link LogRecordProcessor} interface that exports
 * each {@link LogRecord} as it is emitted.
 *
 * NOTE: This {@link LogRecordProcessor} exports every {@link LogRecord}
 * individually instead of batching them together, which can cause significant
 * performance overhead with most exporters. For production use, please consider
 * using the {@link BatchLogRecordProcessor} instead.
 */
export declare class SimpleLogRecordProcessor implements LogRecordProcessor {
  private readonly _exporter;
  private readonly _metrics;
  private _shutdownOnce;
  private _unresolvedExports;
  constructor(options: SimpleLogRecordProcessorOptions);
  onEmit(logRecord: ReadWriteLogRecord, _context?: Context): void;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
  private _shutdown;
}
//# sourceMappingURL=SimpleLogRecordProcessor.d.mts.map