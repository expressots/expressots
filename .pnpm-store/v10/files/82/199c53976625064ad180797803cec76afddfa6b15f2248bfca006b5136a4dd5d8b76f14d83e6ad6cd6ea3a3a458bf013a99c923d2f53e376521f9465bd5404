const require_trace_serializer = require("./trace-serializer.cjs");
const require_response_deserializer = require("./response-deserializer.cjs");
// src/trace/protobuf/trace.ts
const ProtobufTraceSerializer = {
	serializeRequest: (arg) => {
		return require_trace_serializer.serializeTraceExportRequest(arg);
	},
	deserializeResponse: (arg) => {
		return require_response_deserializer.deserializeExportTraceServiceResponse(arg);
	}
};
exports.ProtobufTraceSerializer = ProtobufTraceSerializer;

//# sourceMappingURL=trace.cjs.map