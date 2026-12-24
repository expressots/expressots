"use strict";
const require_semconv = require("../semconv.cjs");
const require_base = require("./base.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/invocations/embedding.ts
/**
* Format a GenAI span name for an embedding invocation adhering to
* OpenTelemetry semantic conventions.
*
* Format: `{gen_ai.operation.name} {gen_ai.request.model}` when model is present,
* or `{gen_ai.operation.name}` when model is omitted.
*
* @param options - Embedding invocation options.
* @returns Standardized span name string.
*/
function getEmbeddingSpanName(options) {
	const operationName = options.operationName ?? "embeddings";
	const model = options.requestModel?.trim();
	return model ? `${operationName} ${model}` : operationName;
}
/**
* Build the span attributes that are known when the embedding span is started.
*
* These are passed to the span at creation time so that they are visible to samplers.
*/
function buildInitialAttributes(options) {
	const attrs = {
		...options.attributes,
		[require_semconv.ATTR_GEN_AI_PROVIDER_NAME]: options.providerName,
		[require_semconv.ATTR_GEN_AI_OPERATION_NAME]: options.operationName ?? "embeddings"
	};
	if (options.requestModel) attrs[require_semconv.ATTR_GEN_AI_REQUEST_MODEL] = options.requestModel;
	if (options.encodingFormats && options.encodingFormats.length > 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_ENCODING_FORMATS] = options.encodingFormats;
	if (options.dimensionCount !== void 0) attrs[require_semconv.ATTR_GEN_AI_EMBEDDINGS_DIMENSION_COUNT] = options.dimensionCount;
	if (options.serverAddress) {
		attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = options.serverAddress;
		if (options.serverPort !== void 0) attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = options.serverPort;
	}
	return attrs;
}
/**
* Manages the lifecycle and telemetry of an Embedding operation.
*
* @experimental This class is experimental and subject to change.
*/
var EmbeddingInvocation = class extends require_base.BaseInvocation {
	_providerName;
	_operationName;
	_requestModel;
	_serverAddress;
	_serverPort;
	_usageInputTokens;
	_responseModel;
	/**
	* Start an embedding invocation, creating and starting the underlying span.
	*
	* @param handler Handler providing the tracer, meter, and completion hooks.
	* @param options Request details, parent context, and initial attributes.
	*/
	constructor(handler, options) {
		super(getEmbeddingSpanName(options), handler, {
			kind: _opentelemetry_api.SpanKind.CLIENT,
			attributes: buildInitialAttributes(options),
			metricAttributes: options.metricAttributes,
			context: options.parentContext,
			startTime: options.startTime
		});
		this._providerName = options.providerName;
		this._operationName = options.operationName ?? "embeddings";
		this._requestModel = options.requestModel;
		this._serverAddress = options.serverAddress;
		this._serverPort = options.serverPort;
	}
	setResponseModel(model) {
		this._responseModel = model;
		this._span.setAttribute(require_semconv.ATTR_GEN_AI_RESPONSE_MODEL, model);
		return this;
	}
	setDimensionCount(count) {
		this._span.setAttribute(require_semconv.ATTR_GEN_AI_EMBEDDINGS_DIMENSION_COUNT, count);
		return this;
	}
	setEncodingFormats(formats) {
		this._span.setAttribute(require_semconv.ATTR_GEN_AI_REQUEST_ENCODING_FORMATS, formats);
		return this;
	}
	/**
	* Semantic convention dimensions shared by all metrics recorded for this invocation.
	*
	* Caller-supplied metric attributes override these; see
	* {@link BaseInvocation._getMetricAttributes}.
	*/
	_getSemconvMetricAttributes() {
		const metricAttrs = {
			[require_semconv.ATTR_GEN_AI_PROVIDER_NAME]: this._providerName,
			[require_semconv.ATTR_GEN_AI_OPERATION_NAME]: this._operationName
		};
		if (this._requestModel) metricAttrs[require_semconv.ATTR_GEN_AI_REQUEST_MODEL] = this._requestModel;
		if (this._responseModel) metricAttrs[require_semconv.ATTR_GEN_AI_RESPONSE_MODEL] = this._responseModel;
		if (this._serverAddress) {
			metricAttrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = this._serverAddress;
			if (this._serverPort !== void 0) metricAttrs[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = this._serverPort;
		}
		return metricAttrs;
	}
	_onInvocationEnd(_endTime, _errorType) {
		if (this._usageInputTokens !== void 0 && this._usageInputTokens >= 0) this._span.setAttribute(require_semconv.ATTR_GEN_AI_USAGE_INPUT_TOKENS, this._usageInputTokens);
	}
	/**
	* Record token usage.
	*
	* Only input token usage is supported for embedding invocations. The
	* `gen_ai.usage.input_tokens` attribute is recorded on the span and the
	* `gen_ai.client.embeddings.operation.input_tokens` metric is recorded when
	* the invocation ends.
	*
	* @param usageInputTokens - The number of input tokens used.
	*/
	setUsage(usageInputTokens) {
		this._usageInputTokens = usageInputTokens;
		return this;
	}
	_recordMetrics(durationSec, errorType) {
		const metricAttrs = this._getMetricAttributes(errorType);
		this._handler.recordEmbeddingsDuration(durationSec, metricAttrs, this._context);
		this._handler.recordEmbeddingsTokenUsage(this._usageInputTokens, metricAttrs, this._context);
	}
};
exports.EmbeddingInvocation = EmbeddingInvocation;

//# sourceMappingURL=embedding.cjs.map