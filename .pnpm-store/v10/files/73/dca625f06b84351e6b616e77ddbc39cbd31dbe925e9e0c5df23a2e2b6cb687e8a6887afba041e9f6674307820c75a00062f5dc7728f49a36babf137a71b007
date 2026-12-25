import { OtlpHttpConfiguration } from "../../configuration/otlp-http-configuration.cjs";
import { ISerializer } from "@opentelemetry/otlp-transformer";
import { IOtlpExportDelegate } from "../../otlp-export-delegate.cjs";
import { ExporterMetrics } from "../../ExporterMetrics.cjs";
/**
 * @deprecated Use {@link createOtlpFetchExportDelegate} instead. Modern browsers use `fetch` with `keepAlive: true` when `sendBeacon` is used. Use a `fetch` polyfill that mimics this behavior to keep using `sendBeacon`.
 */
export declare function createOtlpSendBeaconExportDelegate<Internal, Response>(options: OtlpHttpConfiguration, serializer: ISerializer<Internal, Response>, metrics: ExporterMetrics<Internal>): IOtlpExportDelegate<Internal>;
//# sourceMappingURL=otlp-browser-http-export-delegate.d.cts.map