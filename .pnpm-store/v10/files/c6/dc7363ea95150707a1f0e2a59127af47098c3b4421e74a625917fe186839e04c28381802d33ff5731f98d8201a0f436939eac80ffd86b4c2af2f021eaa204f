const require_logs_serializer = require("./logs-serializer.cjs");
const require_response_deserializer = require("./response-deserializer.cjs");
// src/logs/protobuf/logs.ts
/**
* @experimental this serializer may receive breaking changes in minor versions, pin this package's version when using this constant
*/
const ProtobufLogsSerializer = {
	serializeRequest: (arg) => {
		return require_logs_serializer.serializeLogsExportRequest(arg);
	},
	deserializeResponse: (arg) => {
		return require_response_deserializer.deserializeExportLogsServiceResponse(arg);
	}
};
exports.ProtobufLogsSerializer = ProtobufLogsSerializer;

//# sourceMappingURL=logs.cjs.map