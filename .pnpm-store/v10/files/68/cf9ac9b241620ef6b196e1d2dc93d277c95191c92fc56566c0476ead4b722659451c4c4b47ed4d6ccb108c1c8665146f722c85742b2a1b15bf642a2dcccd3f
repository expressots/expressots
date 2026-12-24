import { SpanStatusCode } from "@opentelemetry/api";
// src/utils.ts
const endSpan = (span, err) => {
	if (err) {
		span.recordException(err);
		span.setStatus({
			code: SpanStatusCode.ERROR,
			message: err.message
		});
	}
	span.end();
};
export { endSpan };

//# sourceMappingURL=utils.mjs.map