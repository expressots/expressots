import { MeterProvider } from "@opentelemetry/api";
import { IOtlpExportDelegate } from "../../otlp-export-delegate.cjs";
import { IExporterMetricsHelper, ISerializer } from "@opentelemetry/otlp-transformer";
import { OtlpNodeHttpConfiguration } from "./configuration/otlp-node-http-configuration.cjs";
import { ExporterMetrics } from "../../ExporterMetrics.cjs";
export declare function createOtlpHttpExporterMetrics<Internal>(metricsComponentType: string, exporterMetricsHelper: IExporterMetricsHelper<Internal>, url: string | undefined, meterProvider: MeterProvider | undefined): ExporterMetrics<Internal>;
export declare function createOtlpHttpExportDelegate<Internal, Response>(options: OtlpNodeHttpConfiguration, serializer: ISerializer<Internal, Response>, metricsComponentType: string, exporterMetricsHelper: IExporterMetricsHelper<Internal>, meterProvider: MeterProvider | undefined): IOtlpExportDelegate<Internal>;
//# sourceMappingURL=otlp-http-export-delegate.d.cts.map