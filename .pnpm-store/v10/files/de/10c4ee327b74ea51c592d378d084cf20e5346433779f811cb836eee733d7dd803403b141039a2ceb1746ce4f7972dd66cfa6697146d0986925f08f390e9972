"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_genai_util = require("@opentelemetry/genai-util");
// src/utils.ts
const SERVER_PORT_FROM_URL_PROTOCOL = {
	"https:": 443,
	"http:": 80
};
/**
* Parse `serverAddress` and `serverPort` from an OpenAI client `baseURL`.
*/
function parseBaseURL(baseURL, diag_ = _opentelemetry_api.diag) {
	if (!baseURL) return {};
	let u;
	try {
		u = new URL(baseURL);
	} catch (ex) {
		diag_.debug(`could not determine server.{address,port} from baseURL: ${ex}`);
		return {};
	}
	if (!u.hostname) return {};
	return {
		serverAddress: u.hostname,
		serverPort: u.port ? Number(u.port) : SERVER_PORT_FROM_URL_PROTOCOL[u.protocol]
	};
}
/** Empty blob payload used when only modality / MIME type should be captured. */
const REDACTED_BLOB_CONTENT = /* @__PURE__ */ new Uint8Array(0);
/**
* HTTP(S) URIs for telemetry omit query, fragment, and credentials so signed
* URLs and tokens are not exported. Non-HTTP(S) URIs are not replayed verbatim.
*/
function redactHttpUriForTelemetry(url) {
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "[redacted-uri]";
		return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
	} catch {
		return "[invalid-uri]";
	}
}
/**
* Map an OpenAI `response_format` or `text.format` specification to a
* standardized `gen_ai.output.type` value.
*/
function responseFormatToOutputType(format) {
	const formatType = format?.type;
	if (!formatType) return;
	switch (formatType) {
		case "json_object":
		case "json_schema": return _opentelemetry_genai_util.GEN_AI_OUTPUT_TYPE_VALUE_JSON;
		case "text": return _opentelemetry_genai_util.GEN_AI_OUTPUT_TYPE_VALUE_TEXT;
		default: return formatType;
	}
}
/**
* Parse a JSON-encoded tool argument or output string when valid JSON,
* otherwise preserve the raw string.
*/
function parseJsonArguments(raw) {
	if (raw == null || raw === "") return;
	try {
		return JSON.parse(raw);
	} catch {
		return raw;
	}
}
/**
* Build a {@link BlobPart} for telemetry without exporting raw binary payloads.
*/
function telemetryBlobPart(modality, mimeType) {
	return {
		type: "blob",
		modality,
		...mimeType ? { mime_type: mimeType } : {},
		content: REDACTED_BLOB_CONTENT
	};
}
/**
* Convert a URL or `data:` URI into a schema-valid {@link UriPart} or
* {@link BlobPart} without exporting signed query strings or decoded payloads.
*/
function parseUriOrBlobPart(url, modality) {
	if (url.startsWith("data:")) {
		const match = /^data:([^;,]+)?(?:;[^,]*)?;base64,/i.exec(url);
		if (match) {
			const [, mimeType] = match;
			return telemetryBlobPart(modality, mimeType);
		}
		return {
			type: "uri",
			modality,
			uri: "data:[redacted]"
		};
	}
	if (url.startsWith("http://") || url.startsWith("https://")) return {
		type: "uri",
		modality,
		uri: redactHttpUriForTelemetry(url)
	};
	return {
		type: "uri",
		modality,
		uri: "[redacted-uri]"
	};
}
function redactedFileData(data) {
	return data.startsWith("data:") ? parseUriOrBlobPart(data, "document") : telemetryBlobPart("document");
}
/**
* Infer embedding vector dimensionality from either a float array or a
* base64-encoded IEEE-754 float32 buffer (`4` bytes per dimension).
*/
function inferEmbeddingDimensions(embedding) {
	if (Array.isArray(embedding)) return embedding.length > 0 ? embedding.length : void 0;
	if (typeof embedding === "string" && embedding.length > 0) {
		const byteLength = Buffer.byteLength(embedding, "base64");
		const dims = Math.floor(byteLength / 4);
		return dims > 0 ? dims : void 0;
	}
}
function nonNegativeTokenCount(count) {
	return count !== void 0 && count >= 0 ? count : void 0;
}
/**
* Map OpenAI Chat Completions `CompletionUsage` into `genai-util`'s
* `TokenUsageDetails`, including reported cache-read and reasoning counts
* and positive audio modality counts.
*/
function extractChatTokenUsage(usage) {
	if (!usage) return;
	const promptAudioTokens = usage.prompt_tokens_details?.audio_tokens;
	const completionAudioTokens = usage.completion_tokens_details?.audio_tokens;
	const modalityUsage = {};
	let hasModalityUsage = false;
	if (promptAudioTokens !== void 0 && promptAudioTokens > 0) {
		modalityUsage.inputTokens = { audio: promptAudioTokens };
		hasModalityUsage = true;
	}
	if (completionAudioTokens !== void 0 && completionAudioTokens > 0) {
		modalityUsage.outputTokens = { audio: completionAudioTokens };
		hasModalityUsage = true;
	}
	return {
		inputTokenCount: usage.prompt_tokens,
		outputTokenCount: usage.completion_tokens,
		reasoningTokenCount: nonNegativeTokenCount(usage.completion_tokens_details?.reasoning_tokens),
		cacheReadTokenCount: nonNegativeTokenCount(usage.prompt_tokens_details?.cached_tokens),
		tokenUsageByModality: hasModalityUsage ? modalityUsage : void 0
	};
}
/**
* Map OpenAI Responses API `ResponseUsage` into `genai-util`'s
* `TokenUsageDetails`.
*/
function extractResponsesTokenUsage(usage) {
	if (!usage) return;
	return {
		inputTokenCount: usage.input_tokens,
		outputTokenCount: usage.output_tokens,
		reasoningTokenCount: nonNegativeTokenCount(usage.output_tokens_details?.reasoning_tokens),
		cacheReadTokenCount: nonNegativeTokenCount(usage.input_tokens_details?.cached_tokens),
		cacheWriteTokenCount: nonNegativeTokenCount(usage.input_tokens_details?.cache_write_tokens)
	};
}
function chatContentToParts(content) {
	if (!content) return [];
	if (typeof content === "string") return [{
		type: "text",
		content
	}];
	if (!Array.isArray(content)) return [];
	const parts = [];
	for (const part of content) switch (part.type) {
		case "text":
			parts.push({
				type: "text",
				content: part.text
			});
			break;
		case "refusal":
			parts.push({
				type: "refusal",
				refusal: part.refusal
			});
			break;
		case "image_url":
			if (part.image_url?.url) parts.push(parseUriOrBlobPart(part.image_url.url, "image"));
			break;
		case "input_audio":
			if (part.input_audio?.data) parts.push(telemetryBlobPart("audio", part.input_audio.format ? `audio/${part.input_audio.format}` : void 0));
			break;
		case "file":
			if (part.file?.file_id) parts.push({
				type: "file",
				modality: "document",
				file_id: part.file.file_id
			});
			else if (part.file?.file_data) parts.push(redactedFileData(part.file.file_data));
			break;
		default: {
			const generic = part;
			parts.push({
				...generic,
				type: typeof generic.type === "string" ? generic.type : "unknown"
			});
			break;
		}
	}
	return parts;
}
function mapChatToolCalls(toolCalls) {
	if (!toolCalls || toolCalls.length === 0) return [];
	return toolCalls.map((tc) => {
		if (tc.type === "function") return {
			type: "tool_call",
			id: tc.id,
			name: tc.function.name,
			arguments: parseJsonArguments(tc.function.arguments)
		};
		return {
			type: "tool_call",
			id: tc.id,
			name: tc.custom.name,
			arguments: tc.custom.input
		};
	});
}
/**
* Convert OpenAI Chat Completions input `messages` to `genai-util`
* `InputMessages`.
*/
function extractChatInputMessages(messages) {
	const result = [];
	for (const msg of messages) {
		const parts = [];
		if (msg.role === "assistant") {
			parts.push(...chatContentToParts(msg.content));
			if (typeof msg.refusal === "string" && msg.refusal.length > 0) parts.push({
				type: "refusal",
				refusal: msg.refusal
			});
			parts.push(...mapChatToolCalls(msg.tool_calls));
			if (msg.function_call) parts.push({
				type: "tool_call",
				name: msg.function_call.name,
				arguments: parseJsonArguments(msg.function_call.arguments)
			});
		} else if (msg.role === "tool") {
			const text = typeof msg.content === "string" ? msg.content : Array.isArray(msg.content) ? msg.content.map((p) => p.text).join("") : "";
			parts.push({
				type: "tool_call_response",
				id: msg.tool_call_id,
				response: parseJsonArguments(text) ?? text
			});
		} else if (msg.role === "function") {
			const text = msg.content ?? "";
			parts.push({
				type: "tool_call_response",
				response: parseJsonArguments(text) ?? text
			});
		} else parts.push(...chatContentToParts(msg.content));
		const chatMsg = {
			role: msg.role,
			parts
		};
		if ("name" in msg && typeof msg.name === "string" && msg.name.length > 0) chatMsg.name = msg.name;
		result.push(chatMsg);
	}
	return result;
}
/**
* Normalize an OpenAI choice `finish_reason` for `OutputMessage.finish_reason`.
*/
function normalizeChatFinishReason(reason) {
	if (reason === "tool_calls" || reason === "function_call") return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_TOOL_CALL;
	if (reason && reason.length > 0) return reason;
	return _opentelemetry_genai_util.GEN_AI_FINISH_REASON_VALUE_ERROR;
}
/**
* Convert OpenAI Chat Completions response `choices` to `genai-util`
* `OutputMessages`.
*/
function extractChatOutputMessages(choices) {
	return choices.map((choice) => {
		const parts = [];
		if (choice.message) {
			if (choice.message.audio) {
				parts.push(telemetryBlobPart("audio"));
				if (choice.message.audio.transcript) parts.push({
					type: "text",
					content: choice.message.audio.transcript
				});
			}
			if (choice.message.content) parts.push({
				type: "text",
				content: choice.message.content
			});
			if (choice.message.refusal) parts.push({
				type: "refusal",
				refusal: choice.message.refusal
			});
			parts.push(...mapChatToolCalls(choice.message.tool_calls));
			if (choice.message.function_call) parts.push({
				type: "tool_call",
				name: choice.message.function_call.name,
				arguments: parseJsonArguments(choice.message.function_call.arguments)
			});
		}
		return {
			role: choice.message?.role ?? "assistant",
			parts,
			finish_reason: normalizeChatFinishReason(choice.finish_reason)
		};
	});
}
/**
* Accumulates streamed `ChatCompletionChunk` deltas across multiple choices and
* multiple concurrent tool calls, updating an `InferenceInvocation`.
*/
var ChatStreamAccumulator = class {
	_captureContent;
	_choices = [];
	_responseIdSet = false;
	_responseModelSet = false;
	constructor(captureContent) {
		this._captureContent = captureContent;
	}
	onChunk(chunk, invocation) {
		if (!this._responseIdSet && chunk.id) {
			this._responseIdSet = true;
			invocation.setResponseId(chunk.id);
		}
		if (!this._responseModelSet && chunk.model) {
			this._responseModelSet = true;
			invocation.setResponseModel(chunk.model);
		}
		if (chunk.usage) {
			const usage = extractChatTokenUsage(chunk.usage);
			if (usage) invocation.setUsage(usage);
		}
		for (const choice of chunk.choices ?? []) {
			const idx = choice.index ?? 0;
			const buf = this._choices[idx] ??= {
				text: [],
				refusal: [],
				toolCalls: []
			};
			if (choice.finish_reason) buf.finishReason = choice.finish_reason;
			if (!this._captureContent || !choice.delta) continue;
			if (choice.delta.content) buf.text.push(choice.delta.content);
			if (choice.delta.refusal) buf.refusal.push(choice.delta.refusal);
			if (choice.delta.function_call) {
				const call = buf.toolCalls[0] ??= { args: [] };
				call.name ??= choice.delta.function_call.name;
				if (choice.delta.function_call.arguments) call.args.push(choice.delta.function_call.arguments);
			}
			for (const tc of choice.delta.tool_calls ?? []) {
				const tcIndex = tc.index ?? 0;
				const tcBuf = buf.toolCalls[tcIndex] ??= {
					id: tc.id,
					name: tc.function?.name,
					args: []
				};
				if (tc.id && !tcBuf.id) tcBuf.id = tc.id;
				if (tc.function?.name && !tcBuf.name) tcBuf.name = tc.function.name;
				if (tc.function?.arguments) tcBuf.args.push(tc.function.arguments);
			}
		}
	}
	finalize(invocation) {
		if (this._choices.length > 0) invocation.setFinishReasons(this._choices.map((choice) => normalizeChatFinishReason(choice?.finishReason)));
		if (!this._captureContent || this._choices.length === 0) return;
		const outputMessages = [];
		for (const buf of this._choices) {
			if (!buf) continue;
			const parts = [];
			if (buf.text.length > 0) parts.push({
				type: "text",
				content: buf.text.join("")
			});
			if (buf.refusal.length > 0) parts.push({
				type: "refusal",
				refusal: buf.refusal.join("")
			});
			for (const tc of buf.toolCalls) {
				if (!tc) continue;
				parts.push({
					type: "tool_call",
					...tc.id ? { id: tc.id } : {},
					name: tc.name ?? "",
					arguments: parseJsonArguments(tc.args.join(""))
				});
			}
			outputMessages.push({
				role: "assistant",
				parts,
				finish_reason: normalizeChatFinishReason(buf.finishReason)
			});
		}
		if (outputMessages.length > 0) invocation.addOutputMessages(outputMessages);
	}
};
exports.ChatStreamAccumulator = ChatStreamAccumulator;
exports.REDACTED_BLOB_CONTENT = REDACTED_BLOB_CONTENT;
exports.extractChatInputMessages = extractChatInputMessages;
exports.extractChatOutputMessages = extractChatOutputMessages;
exports.extractChatTokenUsage = extractChatTokenUsage;
exports.extractResponsesTokenUsage = extractResponsesTokenUsage;
exports.inferEmbeddingDimensions = inferEmbeddingDimensions;
exports.normalizeChatFinishReason = normalizeChatFinishReason;
exports.parseBaseURL = parseBaseURL;
exports.parseJsonArguments = parseJsonArguments;
exports.parseUriOrBlobPart = parseUriOrBlobPart;
exports.redactHttpUriForTelemetry = redactHttpUriForTelemetry;
exports.redactedFileData = redactedFileData;
exports.responseFormatToOutputType = responseFormatToOutputType;
exports.telemetryBlobPart = telemetryBlobPart;

//# sourceMappingURL=utils.cjs.map