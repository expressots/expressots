"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
let _opentelemetry_api = require("@opentelemetry/api");
// src/index.ts
const propagator = new (require("@opentelemetry/core")).W3CTraceContextPropagator();
const TRACE_PARENT_HEADER = "traceparent";
/**
* Builds a W3C traceparent string from a span.
* Returns undefined if the span context is invalid or tracing is suppressed.
*
* Format: "00-{traceId}-{spanId}-{flags}"
* See: https://www.w3.org/TR/trace-context/#traceparent-header
*/
function buildTraceparent(span) {
	const carrier = {};
	propagator.inject(_opentelemetry_api.trace.setSpan(_opentelemetry_api.ROOT_CONTEXT, span), carrier, _opentelemetry_api.defaultTextMapSetter);
	return carrier[TRACE_PARENT_HEADER];
}
function hasValidSqlComment(query) {
	if (query.indexOf("--") >= 0) return true;
	const indexOpeningSlashComment = query.indexOf("/*");
	if (indexOpeningSlashComment < 0) return false;
	return query.indexOf("*/", indexOpeningSlashComment) > indexOpeningSlashComment;
}
function fixedEncodeURIComponent(str) {
	return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
function addSqlCommenterComment(span, query) {
	if (typeof query !== "string" || query.length === 0) return query;
	if (hasValidSqlComment(query)) return query;
	const headers = {};
	propagator.inject(_opentelemetry_api.trace.setSpan(_opentelemetry_api.ROOT_CONTEXT, span), headers, _opentelemetry_api.defaultTextMapSetter);
	const sortedKeys = Object.keys(headers).sort();
	if (sortedKeys.length === 0) return query;
	return `${query} /*${sortedKeys.map((key) => {
		return `${key}='${fixedEncodeURIComponent(headers[key])}'`;
	}).join(",")}*/`;
}
exports.addSqlCommenterComment = addSqlCommenterComment;
exports.buildTraceparent = buildTraceparent;

//# sourceMappingURL=index.cjs.map