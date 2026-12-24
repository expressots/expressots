"use strict";
const require_semconv = require("../semconv.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/v4-v5/utils.ts
function getClientAttributes(options) {
	const attributes = {};
	Object.assign(attributes, {
		[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: require_semconv.DB_SYSTEM_NAME_VALUE_REDIS,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: options?.socket?.host,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: options?.socket?.port
	});
	return attributes;
}
exports.getClientAttributes = getClientAttributes;

//# sourceMappingURL=utils.cjs.map