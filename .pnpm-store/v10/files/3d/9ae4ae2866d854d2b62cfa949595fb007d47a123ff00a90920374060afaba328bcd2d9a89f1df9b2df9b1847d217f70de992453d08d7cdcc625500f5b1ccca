import { ExportResult } from "@opentelemetry/core";
import { IOtlpExportDelegate } from "./otlp-export-delegate.mjs";
import { ExporterMetrics } from "./ExporterMetrics.mjs";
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
//# sourceMappingURL=OTLPExporterBase.d.mts.map