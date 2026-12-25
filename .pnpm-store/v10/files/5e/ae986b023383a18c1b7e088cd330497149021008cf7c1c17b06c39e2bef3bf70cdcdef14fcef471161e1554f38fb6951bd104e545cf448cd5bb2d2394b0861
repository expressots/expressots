import { ExportResult } from "@opentelemetry/core";
import { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace";
import { ExporterConfig } from "./types.cjs";
/**
 * Zipkin Exporter
 */
export declare class ZipkinExporter implements SpanExporter {
  private readonly DEFAULT_SERVICE_NAME;
  private readonly _statusCodeTagName;
  private readonly _statusDescriptionTagName;
  private _urlStr;
  private _send;
  private _getHeaders;
  private _serviceName?;
  private _isShutdown;
  private _sendingPromises;
  constructor(config?: ExporterConfig);
  /**
   * Export spans.
   */
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void;
  /**
   * Shutdown exporter. Noop operation in this exporter.
   */
  shutdown(): Promise<void>;
  /**
   * Exports any pending spans in exporter
   */
  forceFlush(): Promise<void>;
  /**
   * if user defines getExportRequestHeaders in config then this will be called
   * every time before send, otherwise it will be replaced with noop in
   * constructor
   * @default noop
   */
  private _beforeSend;
  /**
   * Transform spans and sends to Zipkin service.
   */
  private _sendSpans;
}
//# sourceMappingURL=zipkin.d.cts.map