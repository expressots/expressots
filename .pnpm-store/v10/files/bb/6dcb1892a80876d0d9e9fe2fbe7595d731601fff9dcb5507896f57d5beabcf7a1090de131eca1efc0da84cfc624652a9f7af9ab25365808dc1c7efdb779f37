import { MeterProvider } from "@opentelemetry/api";
import { ExporterMetrics, IOtlpExportDelegate } from "@opentelemetry/otlp-exporter-base";
import { IExporterMetricsHelper, ISerializer } from "@opentelemetry/otlp-transformer";
import { OtlpGrpcConfiguration } from "./configuration/otlp-grpc-configuration.cjs";
export declare function createOtlpGrpcExporterMetrics<Internal>(metricsComponentType: string, exporterMetricsHelper: IExporterMetricsHelper<Internal>, url: string | undefined, meterProvider: MeterProvider | undefined): ExporterMetrics<Internal>;
export declare function createOtlpGrpcExportDelegate<Internal, Response>(options: OtlpGrpcConfiguration, serializer: ISerializer<Internal, Response>, metricsComponentType: string, exporterMetricsHelper: IExporterMetricsHelper<Internal>, meterProvider: MeterProvider | undefined, grpcName: string, grpcPath: string): IOtlpExportDelegate<Internal>;
//# sourceMappingURL=otlp-grpc-export-delegate.d.cts.map