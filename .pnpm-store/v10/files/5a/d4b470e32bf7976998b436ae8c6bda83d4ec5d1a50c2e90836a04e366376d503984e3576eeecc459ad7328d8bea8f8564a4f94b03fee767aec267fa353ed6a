import { DB_SYSTEM_NAME_VALUE_REDIS } from "../semconv.mjs";
import { ATTR_DB_SYSTEM_NAME, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
// src/v4-v5/utils.ts
function getClientAttributes(options) {
	const attributes = {};
	Object.assign(attributes, {
		[ATTR_DB_SYSTEM_NAME]: DB_SYSTEM_NAME_VALUE_REDIS,
		[ATTR_SERVER_ADDRESS]: options?.socket?.host,
		[ATTR_SERVER_PORT]: options?.socket?.port
	});
	return attributes;
}
export { getClientAttributes };

//# sourceMappingURL=utils.mjs.map