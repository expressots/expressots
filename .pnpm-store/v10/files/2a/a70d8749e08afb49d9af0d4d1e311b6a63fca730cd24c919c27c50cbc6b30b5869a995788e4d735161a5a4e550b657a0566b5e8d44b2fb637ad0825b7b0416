import { OTLPMetricExporterBase, OTLPMetricExporterOptions } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPGRPCExporterConfigNode } from "@opentelemetry/otlp-grpc-exporter-base";
import { MeterProvider } from "@opentelemetry/api";
/**
 * OTLP-gRPC metric exporter
 */
export declare class OTLPMetricExporter extends OTLPMetricExporterBase {
  private readonly _url;
  constructor(config?: OTLPGRPCExporterConfigNode & OTLPMetricExporterOptions);
  /**
   * Sets the meter provider to use to collect metrics for the exporter itself.
   * @experimental This method is experimental and is subject to breaking changes in minor releases.
   */
  setSelfObsMeterProvider(meterProvider: MeterProvider): void;
}
//# sourceMappingURL=OTLPMetricExporter.d.mts.map