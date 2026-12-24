"use strict";
const require_utils = require("./utils.cjs");
let _opentelemetry_genai_util = require("@opentelemetry/genai-util");
// src/responses.ts
const CLIENT_ACTIONABLE_OUTPUT_ITEM_TYPES = /* @__PURE__ */ new Set([
	"apply_patch_call",
	"function_call",
	"custom_tool_call",
	"computer_call",
	"local_shell_call",
	"mcp_approval_request"
]);
/**
* Extract a conversation ID from OpenAI Responses `conversation` request/response
* fields (accepting either a string ID or `{ id: string }`).
*/
function extractResponsesConversationId(conversation) {
	if (!conversation) return;
	if (typeof conversation === "string") return conversation.length > 0 ? conversation : void 0;
	if (typeof conversation === "object" && "id" in conversation) return typeof conversation.id === "string" && conversation.id.length > 0 ? conversation.id : void 0;
}
/**
* Check whether an OpenAI Responses `input` or `output` item array contains
* any conversation compaction items (`type === 'compaction'`).
*/
function hasCompactionItems(items) {
	if (!Array.isArray(items)) return false;
	return items.some((item) => typeof item === "object" && item !== null && "type" in item && item.type === "compaction");
}
/**
* Derive a standardized `FinishReason` from an OpenAI Responses `Response`
* status, incomplete details, and output items.
*/
function deriveResponsesFinishReason(outputItems, status, incompleteDetails) {
	if (status === "queued" || status === "in_progress") return;
	if (status === "failed" || status === "cancelled") return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_ERROR;
	if (status === "incomplete") {
		if (incompleteDetails?.reason === "max_output_tokens") return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_LENGTH;
		if (incompleteDetails?.reason === "content_filter") return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_CONTENT_FILTER;
		return "incomplete";
	}
	for (const item of outputItems) {
		const itemType = item.type;
		if (itemType && CLIENT_ACTIONABLE_OUTPUT_ITEM_TYPES.has(itemType)) return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_TOOL_CALL;
	}
	if (outputItems[outputItems.length - 1]?.type === "compaction") return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_COMPACTION;
	return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_STOP;
}
/**
* Convert top-level OpenAI Responses `instructions` into `genai-util`
* `SystemInstructions`.
*/
function extractResponsesSystemInstructions(instructions) {
	if (typeof instructions !== "string" || instructions.trim().length === 0) return;
	return [{
		type: "text",
		content: instructions
	}];
}
function convertMessageContentParts(contentItems) {
	const parts = [];
	if (typeof contentItems === "string") {
		parts.push({
			type: "text",
			content: contentItems
		});
		return parts;
	}
	if (!Array.isArray(contentItems)) return parts;
	for (const content of contentItems) switch (content.type) {
		case "input_text":
		case "output_text":
			parts.push({
				type: "text",
				content: content.text
			});
			break;
		case "refusal":
			parts.push({
				type: "refusal",
				refusal: content.refusal
			});
			break;
		case "input_image":
			if (content.file_id) parts.push({
				type: "file",
				modality: "image",
				file_id: content.file_id
			});
			else if (content.image_url) parts.push(require_utils.parseUriOrBlobPart(content.image_url, "image"));
			else parts.push({ type: "image" });
			break;
		case "input_file": {
			const fileItem = content;
			if (fileItem.file_id) parts.push({
				type: "file",
				modality: "document",
				file_id: fileItem.file_id
			});
			else if (fileItem.file_data) parts.push(require_utils.redactedFileData(fileItem.file_data));
			else if (fileItem.file_url) parts.push(require_utils.parseUriOrBlobPart(fileItem.file_url, "document"));
			else parts.push({
				...content,
				type: "openai.input_file"
			});
			break;
		}
		default: {
			const raw = content;
			if (raw.type === "input_audio" && raw.input_audio?.data) parts.push(require_utils.telemetryBlobPart("audio", raw.input_audio.format ? `audio/${raw.input_audio.format}` : void 0));
			else parts.push({
				...raw,
				type: typeof raw.type === "string" ? raw.type : "unknown"
			});
			break;
		}
	}
	return parts;
}
function convertReasoningParts(item) {
	const parts = [];
	for (const summary of item.summary ?? []) parts.push({
		type: "reasoning",
		content: summary.text
	});
	for (const content of item.content ?? []) parts.push({
		type: "reasoning",
		content: content.text
	});
	return parts;
}
function convertCompactionPart(item) {
	const part = { type: "compaction" };
	if (item.id) part.id = item.id;
	if (typeof item.content === "string") part.content = item.content;
	return part;
}
function convertFileSearchParts(item) {
	const parts = [{
		type: "server_tool_call",
		id: item.id,
		name: item.type,
		server_tool_call: {
			type: item.type,
			queries: item.queries
		}
	}];
	if (item.results && item.results.length > 0) parts.push({
		type: "server_tool_call_response",
		id: item.id,
		server_tool_call_response: {
			type: item.type,
			results: item.results
		}
	});
	return parts;
}
function convertWebSearchParts(item) {
	return [{
		type: "server_tool_call",
		id: item.id,
		name: item.type,
		server_tool_call: {
			type: item.type,
			action: item.action
		}
	}];
}
function convertCodeInterpreterParts(item) {
	const parts = [{
		type: "server_tool_call",
		id: item.id,
		name: item.type,
		server_tool_call: {
			type: item.type,
			code: item.code,
			container_id: item.container_id
		}
	}];
	if (item.outputs && item.outputs.length > 0) parts.push({
		type: "server_tool_call_response",
		id: item.id,
		server_tool_call_response: {
			type: item.type,
			outputs: item.outputs.map((output) => output.type === "image" ? require_utils.parseUriOrBlobPart(output.url, "image") : output)
		}
	});
	return parts;
}
function convertImageGenerationParts(item) {
	const parts = [{
		type: "server_tool_call",
		id: item.id,
		name: item.type,
		server_tool_call: { type: item.type }
	}];
	if (item.result != null) parts.push({
		type: "server_tool_call_response",
		id: item.id,
		server_tool_call_response: {
			type: item.type,
			result: require_utils.telemetryBlobPart("image")
		}
	});
	return parts;
}
function convertMcpCallParts(item) {
	const parts = [{
		type: "server_tool_call",
		id: item.id,
		name: item.name,
		server_tool_call: {
			type: item.type,
			server_label: item.server_label,
			arguments: require_utils.parseJsonArguments(item.arguments)
		}
	}];
	if (item.output != null || item.error != null) parts.push({
		type: "server_tool_call_response",
		id: item.id,
		server_tool_call_response: {
			type: item.type,
			server_label: item.server_label,
			...item.error != null ? { error: item.error } : { output: item.output }
		}
	});
	return parts;
}
function convertMcpListToolsParts(item) {
	return [{
		type: "server_tool_call_response",
		id: item.id,
		server_tool_call_response: {
			type: item.type,
			server_label: item.server_label,
			...item.error != null ? { error: item.error } : { tools: item.tools }
		}
	}];
}
function convertFunctionCallPart(item) {
	return {
		type: "tool_call",
		id: item.call_id ?? item.id,
		name: item.name,
		arguments: require_utils.parseJsonArguments(item.arguments)
	};
}
function convertCustomToolCallPart(item) {
	return {
		type: "tool_call",
		id: item.call_id ?? item.id,
		name: item.name,
		arguments: item.input
	};
}
function convertComputerCallPart(item) {
	return {
		type: "tool_call",
		id: item.call_id ?? item.id,
		name: item.type,
		arguments: item.action
	};
}
function convertLocalShellCallPart(item) {
	return {
		type: "tool_call",
		id: item.call_id ?? item.id,
		name: item.type,
		arguments: item.action
	};
}
function convertApplyPatchCallPart(item) {
	return {
		type: "tool_call",
		id: item.call_id,
		name: "apply_patch",
		arguments: item.operation
	};
}
function convertToolResult(item) {
	const output = item.output;
	return {
		type: "tool_call_response",
		id: item.call_id ?? item.id,
		response: Array.isArray(output) ? convertMessageContentParts(output) : item.type === "function_call_output" ? require_utils.parseJsonArguments(output) ?? output : output
	};
}
function convertScreenshotResult(item) {
	const { file_id, image_url, type } = item.output;
	return {
		type: "tool_call_response",
		id: item.call_id ?? item.id,
		response: file_id ? {
			type: "file",
			modality: "image",
			file_id
		} : image_url ? require_utils.parseUriOrBlobPart(image_url, "image") : { type }
	};
}
function convertApplyPatchResult(item) {
	return {
		type: "tool_call_response",
		id: item.call_id,
		response: item.output ?? item.status
	};
}
function convertMcpApprovalRequestPart(item) {
	return {
		type: "tool_call",
		id: item.id,
		name: item.name,
		arguments: require_utils.parseJsonArguments(item.arguments),
		server_label: item.server_label
	};
}
function convertInputItemToChatMessage(item) {
	switch (item.type) {
		case "item_reference":
		case null:
		case void 0:
		case "message": return "content" in item ? {
			role: item.role,
			parts: convertMessageContentParts(item.content)
		} : {
			role: "assistant",
			parts: [{
				type: "item_reference",
				id: item.id
			}]
		};
		case "apply_patch_call": return {
			role: "assistant",
			parts: [convertApplyPatchCallPart(item)]
		};
		case "apply_patch_call_output": return {
			role: "tool",
			parts: [convertApplyPatchResult(item)]
		};
		case "function_call": return {
			role: "assistant",
			parts: [convertFunctionCallPart(item)]
		};
		case "custom_tool_call": return {
			role: "assistant",
			parts: [convertCustomToolCallPart(item)]
		};
		case "function_call_output":
		case "custom_tool_call_output": return {
			role: "tool",
			parts: [convertToolResult(item)]
		};
		case "reasoning": return {
			role: "assistant",
			parts: convertReasoningParts(item)
		};
		case "compaction": return {
			role: "assistant",
			parts: [convertCompactionPart(item)]
		};
		case "file_search_call": return {
			role: "assistant",
			parts: convertFileSearchParts(item)
		};
		case "web_search_call": return {
			role: "assistant",
			parts: convertWebSearchParts(item)
		};
		case "code_interpreter_call": return {
			role: "assistant",
			parts: convertCodeInterpreterParts(item)
		};
		case "image_generation_call": return {
			role: "assistant",
			parts: convertImageGenerationParts(item)
		};
		case "mcp_call": return {
			role: "assistant",
			parts: convertMcpCallParts(item)
		};
		case "mcp_list_tools": return {
			role: "assistant",
			parts: convertMcpListToolsParts(item)
		};
		case "mcp_approval_request": return {
			role: "assistant",
			parts: [convertMcpApprovalRequestPart(item)]
		};
		case "mcp_approval_response": {
			const resp = item;
			return {
				role: "tool",
				parts: [{
					type: "tool_call_response",
					id: resp.approval_request_id ?? resp.id,
					response: resp.approve
				}]
			};
		}
		case "computer_call": return {
			role: "assistant",
			parts: [convertComputerCallPart(item)]
		};
		case "computer_call_output": return {
			role: "tool",
			parts: [convertScreenshotResult(item)]
		};
		case "local_shell_call": return {
			role: "assistant",
			parts: [convertLocalShellCallPart(item)]
		};
		case "local_shell_call_output": {
			const out = item;
			return {
				role: "tool",
				parts: [{
					type: "tool_call_response",
					id: out.id,
					response: out.output
				}]
			};
		}
		default: {
			const generic = item;
			return {
				role: typeof generic.role === "string" && generic.role.length > 0 ? generic.role : "user",
				parts: [{
					...generic,
					type: item.type
				}]
			};
		}
	}
}
/**
* Convert OpenAI Responses `params.input` into `genai-util` `InputMessages`.
*/
function convertResponsesInputToMessages(input) {
	if (!input) return [];
	if (typeof input === "string") return [{
		role: "user",
		parts: [{
			type: "text",
			content: input
		}]
	}];
	if (Array.isArray(input)) return input.map(convertInputItemToChatMessage);
	return [];
}
function convertOutputItemToParts(item) {
	const itemType = item.type;
	switch (itemType) {
		case "message": return convertMessageContentParts(item.content);
		case "apply_patch_call": return [convertApplyPatchCallPart(item)];
		case "apply_patch_call_output": return [convertApplyPatchResult(item)];
		case "computer_call_output": return [convertScreenshotResult(item)];
		case "function_call_output":
		case "custom_tool_call_output": return [convertToolResult(item)];
		case "function_call": return [convertFunctionCallPart(item)];
		case "custom_tool_call": return [convertCustomToolCallPart(item)];
		case "reasoning": return convertReasoningParts(item);
		case "compaction": return [convertCompactionPart(item)];
		case "file_search_call": return convertFileSearchParts(item);
		case "web_search_call": return convertWebSearchParts(item);
		case "code_interpreter_call": return convertCodeInterpreterParts(item);
		case "image_generation_call": return convertImageGenerationParts(item);
		case "mcp_call": return convertMcpCallParts(item);
		case "mcp_list_tools": return convertMcpListToolsParts(item);
		case "mcp_approval_request": return [convertMcpApprovalRequestPart(item)];
		case "computer_call": return [convertComputerCallPart(item)];
		case "local_shell_call": return [convertLocalShellCallPart(item)];
		default: return [{
			...item,
			type: itemType ?? "unknown"
		}];
	}
}
/**
* Convert OpenAI Responses `output` items into `genai-util` `OutputMessages`.
*/
function convertResponsesOutputToMessages(outputItems, finishReason) {
	return [{
		role: "assistant",
		parts: outputItems.flatMap(convertOutputItemToParts),
		...finishReason && { finish_reason: finishReason }
	}];
}
exports.convertResponsesInputToMessages = convertResponsesInputToMessages;
exports.convertResponsesOutputToMessages = convertResponsesOutputToMessages;
exports.deriveResponsesFinishReason = deriveResponsesFinishReason;
exports.extractResponsesConversationId = extractResponsesConversationId;
exports.extractResponsesSystemInstructions = extractResponsesSystemInstructions;
exports.hasCompactionItems = hasCompactionItems;

//# sourceMappingURL=responses.cjs.map