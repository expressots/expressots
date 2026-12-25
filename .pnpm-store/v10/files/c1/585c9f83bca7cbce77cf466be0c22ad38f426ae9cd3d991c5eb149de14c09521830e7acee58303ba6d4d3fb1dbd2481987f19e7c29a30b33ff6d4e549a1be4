const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
require("./types.cjs");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
// src/transform.ts
const ZIPKIN_SPAN_KIND_MAPPING = {
	[_opentelemetry_api.SpanKind.CLIENT]: "CLIENT",
	[_opentelemetry_api.SpanKind.SERVER]: "SERVER",
	[_opentelemetry_api.SpanKind.CONSUMER]: "CONSUMER",
	[_opentelemetry_api.SpanKind.PRODUCER]: "PRODUCER",
	[_opentelemetry_api.SpanKind.INTERNAL]: void 0
};
const defaultStatusCodeTagName = "otel.status_code";
const defaultStatusErrorTagName = "error";
/**
* Translate OpenTelemetry ReadableSpan to ZipkinSpan format
* @param span Span to be translated
*/
function toZipkinSpan(span, serviceName, statusCodeTagName, statusErrorTagName) {
	return {
		traceId: span.spanContext().traceId,
		parentId: span.parentSpanContext?.spanId,
		name: span.name,
		id: span.spanContext().spanId,
		kind: ZIPKIN_SPAN_KIND_MAPPING[span.kind],
		timestamp: (0, _opentelemetry_core.hrTimeToMicroseconds)(span.startTime),
		duration: Math.round((0, _opentelemetry_core.hrTimeToMicroseconds)(span.duration)),
		localEndpoint: { serviceName },
		tags: _toZipkinTags(span, statusCodeTagName, statusErrorTagName),
		annotations: span.events.length ? _toZipkinAnnotations(span.events) : void 0
	};
}
/** Converts OpenTelemetry Span properties to Zipkin Tags format. */
function _toZipkinTags({ attributes, resource, status, droppedAttributesCount, droppedEventsCount, droppedLinksCount }, statusCodeTagName, statusErrorTagName) {
	const tags = {};
	for (const key of Object.keys(attributes)) tags[key] = String(attributes[key]);
	if (status.code !== _opentelemetry_api.SpanStatusCode.UNSET) tags[statusCodeTagName] = String(_opentelemetry_api.SpanStatusCode[status.code]);
	if (status.code === _opentelemetry_api.SpanStatusCode.ERROR && status.message) tags[statusErrorTagName] = status.message;
	if (droppedAttributesCount) tags["otel.dropped_attributes_count"] = String(droppedAttributesCount);
	if (droppedEventsCount) tags["otel.dropped_events_count"] = String(droppedEventsCount);
	if (droppedLinksCount) tags["otel.dropped_links_count"] = String(droppedLinksCount);
	Object.keys(resource.attributes).forEach((name) => tags[name] = String(resource.attributes[name]));
	return tags;
}
/**
* Converts OpenTelemetry Events to Zipkin Annotations format.
*/
function _toZipkinAnnotations(events) {
	return events.map((event) => ({
		timestamp: Math.round((0, _opentelemetry_core.hrTimeToMicroseconds)(event.time)),
		value: event.name
	}));
}
exports._toZipkinAnnotations = _toZipkinAnnotations;
exports._toZipkinTags = _toZipkinTags;
exports.defaultStatusCodeTagName = defaultStatusCodeTagName;
exports.defaultStatusErrorTagName = defaultStatusErrorTagName;
exports.toZipkinSpan = toZipkinSpan;

//# sourceMappingURL=transform.cjs.map