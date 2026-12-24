import { ATTR_GEN_AI_AGENT_DESCRIPTION, ATTR_GEN_AI_AGENT_ID, ATTR_GEN_AI_AGENT_NAME, ATTR_GEN_AI_AGENT_VERSION, ATTR_GEN_AI_CONVERSATION_ID, ATTR_GEN_AI_DATA_SOURCE_ID, ATTR_GEN_AI_INPUT_MESSAGES, ATTR_GEN_AI_OPERATION_NAME, ATTR_GEN_AI_OUTPUT_MESSAGES, ATTR_GEN_AI_OUTPUT_TYPE, ATTR_GEN_AI_PROVIDER_NAME, ATTR_GEN_AI_REQUEST_MODEL, ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID, ATTR_GEN_AI_REQUEST_STREAM, ATTR_GEN_AI_RESPONSE_FINISH_REASONS, ATTR_GEN_AI_SYSTEM_INSTRUCTIONS, ATTR_GEN_AI_TOOL_DEFINITIONS, ATTR_GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS, ATTR_GEN_AI_USAGE_AUDIO_INPUT_TOKENS, ATTR_GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS, ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS, ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS, ATTR_GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS, ATTR_GEN_AI_USAGE_IMAGE_INPUT_TOKENS, ATTR_GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS, ATTR_GEN_AI_USAGE_INPUT_TOKENS, ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, ATTR_GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS, ATTR_GEN_AI_USAGE_TEXT_INPUT_TOKENS, ATTR_GEN_AI_USAGE_TEXT_OUTPUT_TOKENS, GEN_AI_FINISH_REASON_VALUE_ERROR, GEN_AI_OPERATION_NAME_VALUE_INVOKE_AGENT } from "../semconv.mjs";
import { formatInputMessages, formatOutputMessages, formatSystemInstructions, formatToolDefinitions, getAgentRequestOptionsAttributes, mergeTokenUsageDetails } from "../utils.mjs";
import { BaseInvocation } from "./base.mjs";
import { SpanKind } from "@opentelemetry/api";
import { ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
// src/invocations/agent.ts
/**
* Format a GenAI span name for an agent invocation adhering to
* OpenTelemetry semantic conventions.
*
* Format: `{gen_ai.operation.name} {gen_ai.agent.name}` when `gen_ai.agent.name`
* is present, or `{gen_ai.operation.name}` when omitted.
*
* @param operationName - The GenAI operation name.
* @param agentName - Optional human-readable agent name.
* @returns Standardized span name string.
*/
function getAgentSpanName(operationName, agentName) {
	const name = agentName?.trim();
	return name ? `${operationName} ${name}` : operationName;
}
/**
* Build the common span attributes known when an agent span is started.
*
* These are passed to the span at creation time so that they are visible to samplers.
* Deferred structured attributes (system instructions, input/output messages, tool
* definitions) are intentionally excluded: they are serialized once when the invocation ends.
*/
function buildCommonInitialAttributes(options, operationName, supportsModelAttributes, includeStream) {
	const attrs = {
		...options.attributes,
		...supportsModelAttributes ? getAgentRequestOptionsAttributes(options.requestOptions, includeStream) : void 0,
		[ATTR_GEN_AI_OPERATION_NAME]: operationName
	};
	if (options.agentName) attrs[ATTR_GEN_AI_AGENT_NAME] = options.agentName;
	if (options.agentDescription) attrs[ATTR_GEN_AI_AGENT_DESCRIPTION] = options.agentDescription;
	if (options.conversationId) attrs[ATTR_GEN_AI_CONVERSATION_ID] = options.conversationId;
	if (options.dataSourceId) attrs[ATTR_GEN_AI_DATA_SOURCE_ID] = options.dataSourceId;
	if (supportsModelAttributes) {
		if (options.outputType) attrs[ATTR_GEN_AI_OUTPUT_TYPE] = options.outputType;
		if (options.requestModel) attrs[ATTR_GEN_AI_REQUEST_MODEL] = options.requestModel;
	}
	return attrs;
}
/**
* Build the span attributes known when a remote client agent span is started.
*/
function buildRemoteInitialAttributes(options, operationName, providerName) {
	const attrs = buildCommonInitialAttributes(options, operationName, true, true);
	if (providerName) attrs[ATTR_GEN_AI_PROVIDER_NAME] = providerName;
	if (options.agentId) attrs[ATTR_GEN_AI_AGENT_ID] = options.agentId;
	if (options.agentVersion) attrs[ATTR_GEN_AI_AGENT_VERSION] = options.agentVersion;
	if (options.previousResponseId) attrs[ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID] = options.previousResponseId;
	if (options.serverAddress) {
		attrs[ATTR_SERVER_ADDRESS] = options.serverAddress;
		if (options.serverPort !== void 0) attrs[ATTR_SERVER_PORT] = options.serverPort;
	}
	return attrs;
}
/**
* Base class managing shared lifecycle and telemetry for GenAI Agent invocations.
*
* Concrete subclasses separate in-process executions ({@link LocalAgentInvocation},
* `SpanKind.INTERNAL`) from remote hosted agent calls ({@link RemoteAgentInvocation},
* `SpanKind.CLIENT`). Create instances via {@link TelemetryHandler.startLocalAgent}
* and {@link TelemetryHandler.startRemoteAgent}.
*
* @experimental This class is experimental and subject to change.
*/
var AgentInvocation = class extends BaseInvocation {
	_operationName;
	_supportsModelAttributes;
	_agentName;
	_requestModel;
	_finishReasons;
	_usage;
	_inputMessages;
	_outputMessages;
	_systemInstructions;
	_toolDefinitions;
	constructor(handler, options, operationName, supportsModelAttributes, kind, initialAttributes) {
		super(getAgentSpanName(operationName, options.agentName), handler, {
			kind,
			attributes: initialAttributes,
			metricAttributes: options.metricAttributes,
			context: options.parentContext,
			startTime: options.startTime
		});
		this._operationName = operationName;
		this._supportsModelAttributes = supportsModelAttributes;
		this._agentName = options.agentName;
		this._requestModel = supportsModelAttributes ? options.requestModel : void 0;
		this._inputMessages = options.inputMessages ? [...options.inputMessages] : void 0;
		this._systemInstructions = options.systemInstructions;
		this._toolDefinitions = options.toolDefinitions ? [...options.toolDefinitions] : void 0;
	}
	/**
	* Set the human-readable name of the GenAI agent (`gen_ai.agent.name`) and update
	* the span name to `{gen_ai.operation.name} {gen_ai.agent.name}`.
	*/
	setAgentName(name) {
		this._agentName = name;
		this._span.setAttribute(ATTR_GEN_AI_AGENT_NAME, name);
		this._span.updateName(getAgentSpanName(this._operationName, name));
		return this;
	}
	/**
	* Set the free-form description of the GenAI agent (`gen_ai.agent.description`).
	*/
	setAgentDescription(description) {
		this._span.setAttribute(ATTR_GEN_AI_AGENT_DESCRIPTION, description);
		return this;
	}
	/**
	* Set the conversation / session / thread ID (`gen_ai.conversation.id`).
	*/
	setConversationId(id) {
		this._span.setAttribute(ATTR_GEN_AI_CONVERSATION_ID, id);
		return this;
	}
	/**
	* Set the data source identifier (`gen_ai.data_source.id`).
	*/
	setDataSourceId(id) {
		this._span.setAttribute(ATTR_GEN_AI_DATA_SOURCE_ID, id);
		return this;
	}
	/**
	* Set the content type requested or produced (`gen_ai.output.type`).
	*/
	setOutputType(outputType) {
		if (this._supportsModelAttributes) this._span.setAttribute(ATTR_GEN_AI_OUTPUT_TYPE, outputType);
		return this;
	}
	/**
	* Set the requested model name (`gen_ai.request.model`).
	*/
	setRequestModel(model) {
		if (this._supportsModelAttributes) {
			this._requestModel = model;
			this._span.setAttribute(ATTR_GEN_AI_REQUEST_MODEL, model);
		}
		return this;
	}
	/**
	* Set finish reasons for the agent response (`gen_ai.response.finish_reasons`).
	*
	* Finalized onto `gen_ai.response.finish_reasons` when the invocation ends.
	*/
	setFinishReasons(reasons) {
		this._finishReasons = [...reasons];
		return this;
	}
	/**
	* Record token usage details onto the agent span (`gen_ai.usage.*`).
	*
	* Populates span attributes only (does not record `gen_ai.client.inference.*`
	* token metrics, avoiding double-counting with child `InferenceInvocation` spans).
	* `cacheReadTokenCount`, `cacheWriteTokenCount`, and `tokenUsageByModality` apply
	* only to {@link RemoteAgentInvocation} (`SpanKind.CLIENT`) spans.
	*
	* May be called multiple times (e.g. when input and output counts arrive separately);
	* defined fields overwrite previously set values rather than summing across turns, and
	* the merged usage is finalized onto the span when the invocation ends.
	*
	* For in-process (`LocalAgentInvocation`) multi-agent runs where nested agents emit
	* their own `invoke_agent` spans (e.g. an agent invoked as a tool), prefer passing
	* only usage from this agent's own model calls when the framework distinguishes it,
	* so token counts are not double-counted across `invoke_agent` spans.
	*/
	setUsage(usage) {
		this._usage = mergeTokenUsageDetails(this._usage, usage);
		return this;
	}
	/**
	* Add input messages to the invocation (`gen_ai.input.messages`).
	*
	* May be called multiple times; messages are accumulated and serialized once when
	* the invocation ends.
	*/
	addInputMessages(messages) {
		(this._inputMessages ??= []).push(...messages);
		return this;
	}
	/**
	* Add output messages to the invocation (`gen_ai.output.messages`).
	*
	* May be called multiple times; messages are accumulated and serialized once when
	* the invocation ends.
	*/
	addOutputMessages(messages) {
		(this._outputMessages ??= []).push(...messages);
		return this;
	}
	/**
	* Set system instructions (`gen_ai.system_instructions`), replacing any previously set value.
	*
	* Serialized once when the invocation ends.
	*/
	setSystemInstructions(instructions) {
		this._systemInstructions = instructions;
		return this;
	}
	/**
	* Set tool definitions available to the agent (`gen_ai.tool.definitions`), replacing any previously set value.
	*
	* Governed by the active content capture mode: recorded on the span only when
	* span content capture is enabled. Serialized once when the invocation ends.
	*/
	setToolDefinitions(definitions) {
		this._toolDefinitions = [...definitions];
		return this;
	}
	/**
	* Finalize finish reasons, token usage, and serialize content attributes
	* (tool definitions, system instructions, and messages) onto the span when
	* span content capture is enabled.
	*/
	_onInvocationEnd(_endTime, _errorType) {
		if (this._supportsModelAttributes && this._finishReasons !== void 0) this._setFinishReasonsAttribute();
		if (this._supportsModelAttributes && this._usage) this._setUsageAttributes(this._usage);
		if (this._contentCaptureMode !== "span_only") return;
		const toolDefinitions = formatToolDefinitions(this._toolDefinitions);
		if (toolDefinitions) this._span.setAttribute(ATTR_GEN_AI_TOOL_DEFINITIONS, toolDefinitions);
		const systemInstructions = formatSystemInstructions(this._systemInstructions);
		if (systemInstructions) this._span.setAttribute(ATTR_GEN_AI_SYSTEM_INSTRUCTIONS, systemInstructions);
		const inputMessages = formatInputMessages(this._inputMessages);
		if (inputMessages) this._span.setAttribute(ATTR_GEN_AI_INPUT_MESSAGES, inputMessages);
		const outputMessages = formatOutputMessages(this._outputMessages);
		if (outputMessages) this._span.setAttribute(ATTR_GEN_AI_OUTPUT_MESSAGES, outputMessages);
	}
	/**
	* Populate `gen_ai.response.finish_reasons` on the span, filling any expected
	* choice position that did not receive a finish reason with `'error'`.
	*/
	_setFinishReasonsAttribute() {
		const expectedCount = Math.max(1, this._outputMessages?.length ?? 0, this._finishReasons?.length ?? 0);
		const reasons = [];
		for (let i = 0; i < expectedCount; i++) {
			const reason = this._finishReasons?.[i];
			reasons.push(reason != null && reason !== "" ? reason : GEN_AI_FINISH_REASON_VALUE_ERROR);
		}
		this._span.setAttribute(ATTR_GEN_AI_RESPONSE_FINISH_REASONS, reasons);
	}
	_setUsageAttributes(usage) {
		this._setTokenUsageAttributeIfNonNegative(ATTR_GEN_AI_USAGE_INPUT_TOKENS, usage.inputTokenCount);
		this._setTokenUsageAttributeIfNonNegative(ATTR_GEN_AI_USAGE_OUTPUT_TOKENS, usage.outputTokenCount);
	}
	_setTokenUsageAttributeIfNonNegative(key, tokenCount) {
		if (tokenCount !== void 0 && tokenCount >= 0) this._span.setAttribute(key, tokenCount);
	}
	_setTokenUsageAttributeIfPositive(key, tokenCount) {
		if (tokenCount !== void 0 && tokenCount > 0) this._span.setAttribute(key, tokenCount);
	}
};
/**
* Manages the lifecycle and telemetry of an in-process Agent, Workflow, or Framework
* Entrypoint invocation (`gen_ai.invoke_agent.internal`, {@link SpanKind.INTERNAL}).
*
* @experimental This class is experimental and subject to change.
*/
var LocalAgentInvocation = class extends AgentInvocation {
	_inferenceCalls;
	_toolCalls;
	/**
	* Start an in-process agent invocation, creating and starting the underlying
	* `SpanKind.INTERNAL` span.
	*
	* @param handler Handler providing the tracer, meter, and completion hooks.
	* @param options Agent details, parent context, and initial attributes.
	*/
	constructor(handler, options = {}) {
		const operationName = options.operationName ?? "invoke_agent";
		const supportsModelAttributes = operationName === GEN_AI_OPERATION_NAME_VALUE_INVOKE_AGENT;
		super(handler, options, operationName, supportsModelAttributes, SpanKind.INTERNAL, buildCommonInitialAttributes(options, operationName, supportsModelAttributes, false));
		if (options.trackInferenceCalls) this._inferenceCalls = 0;
		if (options.trackToolCalls) this._toolCalls = 0;
	}
	/**
	* Set the total number of inference (model) calls made during this in-process agent invocation.
	*
	* Recorded on the `gen_ai.invoke_agent.inference_calls` histogram when the invocation ends.
	*/
	setInferenceCalls(count) {
		this._inferenceCalls = count;
		return this;
	}
	/**
	* Increment the number of inference (model) calls made during this in-process agent invocation.
	*
	* Recorded on the `gen_ai.invoke_agent.inference_calls` histogram when the invocation ends.
	*/
	recordInferenceCall(count = 1) {
		this._inferenceCalls = (this._inferenceCalls ?? 0) + count;
		return this;
	}
	/**
	* Set the total number of tool calls made during this in-process agent invocation.
	*
	* Recorded on the `gen_ai.invoke_agent.tool_calls` histogram when the invocation ends.
	*/
	setToolCalls(count) {
		this._toolCalls = count;
		return this;
	}
	/**
	* Increment the number of tool calls made during this in-process agent invocation.
	*
	* Recorded on the `gen_ai.invoke_agent.tool_calls` histogram when the invocation ends.
	*/
	recordToolCall(count = 1) {
		this._toolCalls = (this._toolCalls ?? 0) + count;
		return this;
	}
	/**
	* Semantic convention dimensions for `gen_ai.invoke_agent.duration`.
	*/
	_getSemconvMetricAttributes() {
		const metricAttrs = { [ATTR_GEN_AI_OPERATION_NAME]: this._operationName };
		if (this._agentName) metricAttrs[ATTR_GEN_AI_AGENT_NAME] = this._agentName;
		if (this._requestModel) metricAttrs[ATTR_GEN_AI_REQUEST_MODEL] = this._requestModel;
		return metricAttrs;
	}
	/**
	* Build metric attributes for `gen_ai.invoke_agent.inference_calls` and
	* `gen_ai.invoke_agent.tool_calls`, which define `gen_ai.operation.name` and
	* `gen_ai.agent.name` as dimensions (without `gen_ai.request.model` or `error.type`).
	*/
	_getCallCountMetricAttributes() {
		const semconvAttrs = { [ATTR_GEN_AI_OPERATION_NAME]: this._operationName };
		if (this._agentName) semconvAttrs[ATTR_GEN_AI_AGENT_NAME] = this._agentName;
		return {
			...semconvAttrs,
			...this._metricAttributes
		};
	}
	_recordMetrics(durationSec, errorType) {
		this._handler.recordInvokeAgentDuration(durationSec, this._getMetricAttributes(errorType), this._context);
		if (this._inferenceCalls !== void 0 && this._inferenceCalls >= 0) this._handler.recordInvokeAgentInferenceCalls(this._inferenceCalls, this._getCallCountMetricAttributes(), this._context);
		if (this._toolCalls !== void 0 && this._toolCalls >= 0) this._handler.recordInvokeAgentToolCalls(this._toolCalls, this._getCallCountMetricAttributes(), this._context);
	}
};
/**
* Manages the lifecycle and telemetry of a remote client Agent invocation
* (`gen_ai.client.invoke_agent`, {@link SpanKind.CLIENT}).
*
* @experimental This class is experimental and subject to change.
*/
var RemoteAgentInvocation = class extends AgentInvocation {
	_providerName;
	_serverAddress;
	_serverPort;
	/**
	* Start a remote client agent invocation, creating and starting the underlying
	* `SpanKind.CLIENT` span.
	*
	* @param handler Handler providing the tracer, meter, and completion hooks.
	* @param options Remote agent details, provider name, parent context, and initial attributes.
	*/
	constructor(handler, options) {
		const operationName = options.operationName ?? "invoke_agent";
		const providerName = typeof options.providerName === "string" ? options.providerName.trim() : "";
		super(handler, options, operationName, true, SpanKind.CLIENT, buildRemoteInitialAttributes(options, operationName, providerName));
		if (!providerName) handler.getDiag().warn("RemoteAgentInvocation started with an empty providerName; gen_ai.provider.name will be omitted.");
		this._providerName = providerName;
		this._serverAddress = options.serverAddress;
		this._serverPort = options.serverPort;
	}
	/**
	* Set the unique identifier of the GenAI agent (`gen_ai.agent.id`).
	*/
	setAgentId(id) {
		this._span.setAttribute(ATTR_GEN_AI_AGENT_ID, id);
		return this;
	}
	/**
	* Set the version of the GenAI agent (`gen_ai.agent.version`).
	*/
	setAgentVersion(version) {
		this._span.setAttribute(ATTR_GEN_AI_AGENT_VERSION, version);
		return this;
	}
	/**
	* Set the unique identifier of the previous response (`gen_ai.request.previous_response.id`).
	*/
	setPreviousResponseId(id) {
		this._span.setAttribute(ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID, id);
		return this;
	}
	/**
	* Set the request streaming attribute to true (`gen_ai.request.stream`).
	*/
	setStreaming() {
		this._span.setAttribute(ATTR_GEN_AI_REQUEST_STREAM, true);
		return this;
	}
	/**
	* Semantic convention dimensions for `gen_ai.client.invoke_agent.duration`.
	*/
	_getSemconvMetricAttributes() {
		const metricAttrs = { [ATTR_GEN_AI_OPERATION_NAME]: this._operationName };
		if (this._providerName) metricAttrs[ATTR_GEN_AI_PROVIDER_NAME] = this._providerName;
		if (this._agentName) metricAttrs[ATTR_GEN_AI_AGENT_NAME] = this._agentName;
		if (this._requestModel) metricAttrs[ATTR_GEN_AI_REQUEST_MODEL] = this._requestModel;
		if (this._serverAddress) {
			metricAttrs[ATTR_SERVER_ADDRESS] = this._serverAddress;
			if (this._serverPort !== void 0) metricAttrs[ATTR_SERVER_PORT] = this._serverPort;
		}
		return metricAttrs;
	}
	_recordMetrics(durationSec, errorType) {
		this._handler.recordClientInvokeAgentDuration(durationSec, this._getMetricAttributes(errorType), this._context);
	}
	_setUsageAttributes(usage) {
		super._setUsageAttributes(usage);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS, usage.cacheReadTokenCount);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS, usage.cacheWriteTokenCount);
		const modality = usage.tokenUsageByModality;
		if (!modality) return;
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_TEXT_INPUT_TOKENS, modality.inputTokens?.text);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_TEXT_OUTPUT_TOKENS, modality.outputTokens?.text);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS, modality.cacheReadTokens?.text);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_IMAGE_INPUT_TOKENS, modality.inputTokens?.image);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS, modality.outputTokens?.image);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS, modality.cacheReadTokens?.image);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_AUDIO_INPUT_TOKENS, modality.inputTokens?.audio);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS, modality.outputTokens?.audio);
		this._setTokenUsageAttributeIfPositive(ATTR_GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS, modality.cacheReadTokens?.audio);
	}
};
export { AgentInvocation, LocalAgentInvocation, RemoteAgentInvocation };

//# sourceMappingURL=agent.mjs.map