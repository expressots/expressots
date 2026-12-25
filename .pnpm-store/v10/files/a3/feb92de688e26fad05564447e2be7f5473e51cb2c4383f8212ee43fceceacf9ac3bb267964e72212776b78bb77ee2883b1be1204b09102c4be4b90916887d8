"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
// src/utils.ts
const endSpan = (span, err) => {
	if (err) {
		span.recordException(err);
		span.setStatus({
			code: _opentelemetry_api.SpanStatusCode.ERROR,
			message: err.message
		});
	}
	span.end();
};
exports.endSpan = endSpan;

//# sourceMappingURL=utils.cjs.map