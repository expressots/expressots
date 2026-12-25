"use strict";
const require_semconv = require("../semconv.cjs");
const require_utils = require("../utils.cjs");
const require_base = require("./base.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/invocations/tool.ts
/**
* Build the span attributes that are known when the tool span is started.
*
* These are passed to the span at creation time so that they are visible to samplers.
* The semantic convention attributes are applied after the caller's custom attributes so
* that a caller cannot accidentally overwrite the required `gen_ai.operation.name` and
* `gen_ai.tool.name`; use `operationName` to override the operation name deliberately.
*
* `gen_ai.agent.name` is resolved here rather than after the span starts because the
* semantic conventions list it, alongside `gen_ai.operation.name`, as an attribute that
* SHOULD be available to samplers at span creation time.
*/
function buildInitialAttributes(options, operationName) {
	const attrs = {
		...options.attributes,
		[require_semconv.ATTR_GEN_AI_OPERATION_NAME]: operationName,
		[require_semconv.ATTR_GEN_AI_TOOL_NAME]: options.toolName
	};
	if (options.agentName) attrs[require_semconv.ATTR_GEN_AI_AGENT_NAME] = options.agentName;
	if (options.conversationId) attrs[require_semconv.ATTR_GEN_AI_CONVERSATION_ID] = options.conversationId;
	if (options.toolDescription) attrs[require_semconv.ATTR_GEN_AI_TOOL_DESCRIPTION] = options.toolDescription;
	if (options.toolCallId) attrs[require_semconv.ATTR_GEN_AI_TOOL_CALL_ID] = options.toolCallId;
	if (options.toolType) attrs[require_semconv.ATTR_GEN_AI_TOOL_TYPE] = options.toolType;
	return attrs;
}
/**
* Manages the lifecycle and telemetry of a Tool execution.
*
* @experimental This class is experimental and subject to change.
*/
var ToolInvocation = class extends require_base.BaseInvocation {
	_toolName;
	_toolType;
	_agentName;
	_result;
	/**
	* Start a tool execution invocation, creating and starting the underlying span.
	*
	* Tool executions run in-process, so the span is created with {@link SpanKind.INTERNAL}.
	*
	* @param handler Handler providing the tracer, meter, and completion hooks.
	* @param options Tool details, parent context, and initial attributes.
	*/
	constructor(handler, options) {
		const operationName = options.operationName ?? "execute_tool";
		super(`${operationName} ${options.toolName}`, handler, {
			kind: _opentelemetry_api.SpanKind.INTERNAL,
			attributes: buildInitialAttributes(options, operationName),
			metricAttributes: options.metricAttributes,
			context: options.parentContext,
			startTime: options.startTime
		});
		this._toolName = options.toolName;
		this._toolType = options.toolType;
		this._agentName = options.agentName;
		if (options.toolArguments !== void 0 && this._contentCaptureMode === "span_only") {
			const formatted = require_utils.serializeContent(options.toolArguments);
			if (formatted) this._span.setAttribute(require_semconv.ATTR_GEN_AI_TOOL_CALL_ARGUMENTS, formatted);
		}
	}
	/**
	* Record the value returned by the tool call (`gen_ai.tool.call.result`).
	*
	* Per the semantic conventions this attribute describes the result of a *successful*
	* execution, so it should not be called on the error path; report failures with
	* {@link fail} instead.
	*/
	setResult(result) {
		this._result = result;
		return this;
	}
	/**
	* Semantic convention dimensions for `gen_ai.execute_tool.duration`:
	* `gen_ai.tool.name` (required) and `gen_ai.agent.name` / `gen_ai.tool.type` when
	* known. Caller-supplied metric attributes override these; see
	* {@link BaseInvocation._getMetricAttributes}.
	*/
	_getSemconvMetricAttributes() {
		const metricAttrs = { [require_semconv.ATTR_GEN_AI_TOOL_NAME]: this._toolName };
		if (this._agentName) metricAttrs[require_semconv.ATTR_GEN_AI_AGENT_NAME] = this._agentName;
		if (this._toolType) metricAttrs[require_semconv.ATTR_GEN_AI_TOOL_TYPE] = this._toolType;
		return metricAttrs;
	}
	/**
	* Record `gen_ai.execute_tool.duration`, with `error.type` on failure.
	*/
	_recordMetrics(durationSec, errorType) {
		const metricAttrs = this._getMetricAttributes(errorType);
		this._handler.recordExecuteToolDuration(durationSec, metricAttrs, this._context);
	}
	/**
	* Hook for subclasses to emit invocation specific telemetry.
	*/
	_onInvocationEnd(_endTime, _errorType) {
		if (_errorType === void 0) {
			if (this._result !== void 0 && this._contentCaptureMode === "span_only") {
				const formatted = require_utils.serializeContent(this._result);
				if (formatted) this._span.setAttribute(require_semconv.ATTR_GEN_AI_TOOL_CALL_RESULT, formatted);
			}
		}
	}
};
exports.ToolInvocation = ToolInvocation;

//# sourceMappingURL=tool.cjs.map