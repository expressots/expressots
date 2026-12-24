"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
// src/v2-v3/utils.ts
const endSpan = (span, err) => {
	if (err) span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message: err.message
	});
	span.end();
};
const getTracedCreateClient = (original) => {
	return function createClientTrace() {
		const client = original.apply(this, arguments);
		return _opentelemetry_api.context.bind(_opentelemetry_api.context.active(), client);
	};
};
const getTracedCreateStreamTrace = (original) => {
	return function create_stream_trace() {
		if (!Object.prototype.hasOwnProperty.call(this, "stream")) Object.defineProperty(this, "stream", {
			get() {
				return this._patched_redis_stream;
			},
			set(val) {
				_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), val);
				this._patched_redis_stream = val;
			}
		});
		return original.apply(this, arguments);
	};
};
exports.endSpan = endSpan;
exports.getTracedCreateClient = getTracedCreateClient;
exports.getTracedCreateStreamTrace = getTracedCreateStreamTrace;

//# sourceMappingURL=utils.cjs.map