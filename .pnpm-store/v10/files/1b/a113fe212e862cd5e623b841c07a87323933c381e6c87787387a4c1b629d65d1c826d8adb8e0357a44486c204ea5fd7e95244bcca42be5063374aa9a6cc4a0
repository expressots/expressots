import "./_virtual/_rolldown/runtime.mjs";
import { ExporterMetrics, createOtlpNetworkExportDelegate } from "@opentelemetry/otlp-exporter-base";
import { createOtlpGrpcExporterTransport } from "./grpc-exporter-transport.mjs";
import { ATTR_RPC_RESPONSE_STATUS_CODE } from "./semconv.mjs";
import { createRequire as __createRequire } from "node:module";
function __require() {
	const require = __createRequire(import.meta.url);
	__require = () => require;
	return require;
}
// src/otlp-grpc-export-delegate.ts
function createOtlpGrpcExporterMetrics(metricsComponentType, exporterMetricsHelper, url, meterProvider) {
	return new ExporterMetrics({
		componentType: metricsComponentType,
		metricsHelper: exporterMetricsHelper,
		url,
		meterProvider,
		responseAttributesFromError: (error) => {
			if (!error) return { [ATTR_RPC_RESPONSE_STATUS_CODE]: "OK" };
			if (!isServiceError(error)) return {};
			const { status } = (/* @__PURE__ */ __require())("@grpc/grpc-js");
			const statusName = status[error.code] ?? "UNKNOWN";
			return { [ATTR_RPC_RESPONSE_STATUS_CODE]: statusName };
		}
	});
}
function createOtlpGrpcExportDelegate(options, serializer, metricsComponentType, exporterMetricsHelper, meterProvider, grpcName, grpcPath) {
	return createOtlpNetworkExportDelegate(options, serializer, createOtlpGrpcExporterMetrics(metricsComponentType, exporterMetricsHelper, options.url, meterProvider), createOtlpGrpcExporterTransport({
		address: options.url,
		compression: options.compression,
		credentials: options.credentials,
		metadata: options.metadata,
		userAgent: options.userAgent,
		grpcName,
		grpcPath
	}));
}
function isServiceError(error) {
	return typeof error === "object" && error !== null && "code" in error && typeof error.code === "number";
}
export { createOtlpGrpcExportDelegate, createOtlpGrpcExporterMetrics };

//# sourceMappingURL=otlp-grpc-export-delegate.mjs.map