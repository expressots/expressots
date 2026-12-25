const require_metrics_serializer = require("./metrics-serializer.cjs");
const require_response_deserializer = require("./response-deserializer.cjs");
// src/metrics/protobuf/metrics.ts
const ProtobufMetricsSerializer = {
	serializeRequest: (arg) => {
		return require_metrics_serializer.serializeMetricsExportRequest(arg);
	},
	deserializeResponse: (arg) => {
		return require_response_deserializer.deserializeExportMetricsServiceResponse(arg);
	}
};
exports.ProtobufMetricsSerializer = ProtobufMetricsSerializer;

//# sourceMappingURL=metrics.cjs.map