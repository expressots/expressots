import { serializeLogsExportRequest } from "./logs-serializer.mjs";
import { deserializeExportLogsServiceResponse } from "./response-deserializer.mjs";
// src/logs/protobuf/logs.ts
/**
* @experimental this serializer may receive breaking changes in minor versions, pin this package's version when using this constant
*/
const ProtobufLogsSerializer = {
	serializeRequest: (arg) => {
		return serializeLogsExportRequest(arg);
	},
	deserializeResponse: (arg) => {
		return deserializeExportLogsServiceResponse(arg);
	}
};
export { ProtobufLogsSerializer };

//# sourceMappingURL=logs.mjs.map