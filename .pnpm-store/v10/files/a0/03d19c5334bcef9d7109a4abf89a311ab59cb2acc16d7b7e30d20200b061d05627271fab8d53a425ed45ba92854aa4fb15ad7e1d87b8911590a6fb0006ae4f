import { ExportResult } from "@opentelemetry/core";
import "./exporter-transport.cjs";
import "./bounded-queue-export-promise-handler.cjs";
import { ExporterMetrics } from "./ExporterMetrics.cjs";
/**
 * Internally shared export logic for OTLP.
 */
export interface IOtlpExportDelegate<Internal> {
  export(internalRepresentation: Internal, resultCallback: (result: ExportResult) => void): void;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
  setMetrics(metrics: ExporterMetrics<Internal>): void;
}
//# sourceMappingURL=otlp-export-delegate.d.cts.map