import { ExportResult } from "@opentelemetry/core";
import "@opentelemetry/otlp-transformer";
import { ExporterMetrics } from "./ExporterMetrics.mjs";
/**
 * Internally shared export logic for OTLP.
 */
export interface IOtlpExportDelegate<Internal> {
  export(internalRepresentation: Internal, resultCallback: (result: ExportResult) => void): void;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
  setMetrics(metrics: ExporterMetrics<Internal>): void;
}
//# sourceMappingURL=otlp-export-delegate.d.mts.map