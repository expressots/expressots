import { ExportResult } from "@opentelemetry/core";
import { IOtlpExportDelegate } from "./otlp-export-delegate.cjs";
import { ExporterMetrics } from "./ExporterMetrics.cjs";
export declare class OTLPExporterBase<Internal> {
  private _delegate;
  constructor(delegate: IOtlpExportDelegate<Internal>);
  /**
   * Export items.
   * @param items
   * @param resultCallback
   */
  export(items: Internal, resultCallback: (result: ExportResult) => void): void;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
  protected setMetrics(metrics: ExporterMetrics<Internal>): void;
}
//# sourceMappingURL=OTLPExporterBase.d.cts.map