import { SpanStatusCode, context } from "@opentelemetry/api";
// src/v2-v3/utils.ts
const endSpan = (span, err) => {
	if (err) span.setStatus({
		code: SpanStatusCode.ERROR,
		message: err.message
	});
	span.end();
};
const getTracedCreateClient = (original) => {
	return function createClientTrace() {
		const client = original.apply(this, arguments);
		return context.bind(context.active(), client);
	};
};
const getTracedCreateStreamTrace = (original) => {
	return function create_stream_trace() {
		if (!Object.prototype.hasOwnProperty.call(this, "stream")) Object.defineProperty(this, "stream", {
			get() {
				return this._patched_redis_stream;
			},
			set(val) {
				context.bind(context.active(), val);
				this._patched_redis_stream = val;
			}
		});
		return original.apply(this, arguments);
	};
};
export { endSpan, getTracedCreateClient, getTracedCreateStreamTrace };

//# sourceMappingURL=utils.mjs.map