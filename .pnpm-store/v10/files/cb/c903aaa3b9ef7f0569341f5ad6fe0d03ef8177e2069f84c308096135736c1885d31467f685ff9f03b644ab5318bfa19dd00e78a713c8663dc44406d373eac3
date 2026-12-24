"use strict";
const require_semconv = require("./semconv.cjs");
// src/utils.ts
/**
* Serialize arbitrary data to a JSON string or string representation safely.
*
* @param content - Content to serialize (object, primitive, or nullish).
* @returns JSON string for objects, empty string for null/undefined, or plain string.
*/
function serializeContent(content) {
	if (typeof content === "string") return content;
	if (content == null) return "";
	if (typeof content === "function") return "[Unserializable Content]";
	try {
		const jsonResult = JSON.stringify(content);
		if (jsonResult !== void 0) return jsonResult;
	} catch {}
	try {
		return String(content);
	} catch {
		return "[Unserializable Content]";
	}
}
function uint8ArrayToBase64(bytes) {
	if (typeof Buffer !== "undefined") return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
	let binary = "";
	for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}
/**
* JSON.stringify replacer function for message serialization.
*
* Ensures binary content (Uint8Array and Node.js Buffer instances) is serialized
* as base64-encoded strings per OpenTelemetry GenAI semantic conventions.
* Reads `this[key]` to intercept raw `Buffer` instances before Node.js's built-in
* `Buffer.prototype.toJSON()` converts them into plain objects.
*
* @param this - The parent object/array holding the property currently being serialized.
* @param key - The property key or array index being stringified.
* @param value - The value after any `toJSON()` conversion, or raw value.
* @returns The base64 string for binary data, or the original/transformed value.
*/
function serializeMessageReplacer(key, value) {
	const rawValue = this[key];
	if (rawValue instanceof Uint8Array) return uint8ArrayToBase64(rawValue);
	return value;
}
/**
* Format input messages into a JSON string for span attribute storage.
*
* @param messages - Input messages payload to format.
* @returns JSON string representation of input messages, or `undefined` if empty/invalid.
*/
function formatInputMessages(messages) {
	if (!messages || messages.length === 0) return;
	try {
		return JSON.stringify(messages, serializeMessageReplacer);
	} catch {
		return;
	}
}
/**
* Format output messages into a JSON string for span attribute storage.
*
* @param messages - Output messages payload to format.
* @returns JSON string representation of output messages, or `undefined` if empty/invalid.
*/
function formatOutputMessages(messages) {
	if (!messages || messages.length === 0) return;
	try {
		return JSON.stringify(messages, serializeMessageReplacer);
	} catch {
		return;
	}
}
/**
* Type guard checking if a candidate object conforms to SystemInstructionPart.
*/
function isSystemInstructionPart(part) {
	if (typeof part !== "object" || part === null || Array.isArray(part)) return false;
	if (!("type" in part) || typeof part.type !== "string" || part.type.trim().length === 0) return false;
	if (part.type === "text" && (!("content" in part) || typeof part.content !== "string")) return false;
	return true;
}
/**
* Normalizes system instructions into a standard SystemInstructions array.
*
* Handles:
* - Plain string instructions: wrapped in a single TextPart.
* - Serialized JSON string of SystemInstructions parts: validated and preserved.
* - SystemInstructions array: passed through if non-empty.
* - Empty strings, whitespace, or empty arrays: returns undefined.
*/
function normalizeSystemInstructions(instructions) {
	if (!instructions) return;
	if (typeof instructions === "string") {
		const trimmed = instructions.trim();
		if (trimmed.length === 0) return;
		if (trimmed.startsWith("[")) try {
			const parsed = JSON.parse(trimmed);
			if (Array.isArray(parsed)) {
				if (parsed.length === 0) return;
				if (parsed.every(isSystemInstructionPart)) return parsed;
			}
		} catch {}
		return [{
			type: "text",
			content: instructions
		}];
	}
	if (Array.isArray(instructions)) {
		if (instructions.length === 0) return;
		return instructions;
	}
}
/**
* Format system instructions into a JSON string conforming to
* OpenTelemetry GenAI semantic conventions.
*
* Note: Serialization to a JSON string is done because OpenTelemetry JS
* does not currently support complex/structured attribute values on spans.
* Per semantic conventions, structured attributes should be serialized to a
* JSON string on spans until complex attributes are supported.
*
* @see https://github.com/open-telemetry/opentelemetry-js/issues/7071
*
* @param instructions - System instructions payload to format.
* @returns JSON string representation of system instructions, or `undefined` if empty/invalid.
*/
function formatSystemInstructions(instructions) {
	const normalized = normalizeSystemInstructions(instructions);
	if (!normalized) return;
	try {
		return JSON.stringify(normalized);
	} catch {
		return;
	}
}
/**
* Format tool definitions into a JSON string for span attribute storage.
*
* @param definitions - Tool definitions payload to format.
* @returns JSON string representation of tool definitions, or `undefined` if empty/invalid.
*/
function formatToolDefinitions(definitions) {
	if (!definitions || definitions.length === 0) return;
	try {
		return JSON.stringify(definitions);
	} catch {
		return;
	}
}
/**
* Extract a standard `error.type` attribute value from an error or exception
* following OpenTelemetry GenAI semantic conventions.
*
* Resolution order:
* 1. Error `code` if present and non-empty (e.g., `'ECONNREFUSED'`, `404`, `'429'`)
* 2. Explicit `error.name` if set and not the default `'Error'` (e.g., `'RateLimitError'`)
* 3. Class / constructor name for subclasses (e.g., `class CustomAPIError extends Error`)
* 4. Fallback `'_OTHER'`
*
* @param error - The caught error, exception, or value.
* @returns The standardized error type string.
*/
function getErrorType(error) {
	if (error instanceof Error) {
		if ("code" in error && error.code != null && String(error.code).trim().length > 0) return String(error.code);
		if (error.name && error.name !== "Error") return error.name;
		const constructorName = error.constructor?.name;
		if (constructorName && constructorName !== "Error" && constructorName !== "Object") return constructorName;
		return error.name || "Error";
	}
	return "_OTHER";
}
/**
* Extract OpenTelemetry span attributes from GenAI inference request options.
*
* All returned attributes are defined by the GenAI semantic conventions on the
* inference span only, so this helper is not applicable to other invocation
* types.
*
* @param requestOptions - Optional inference request options to extract attributes from.
* @returns Attributes object populated with GenAI request semantic conventions.
*/
function getRequestOptionsAttributes(requestOptions) {
	const attrs = {};
	if (!requestOptions) return attrs;
	if (requestOptions.temperature !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestOptions.temperature;
	if (requestOptions.topP !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestOptions.topP;
	if (requestOptions.topK !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_TOP_K] = requestOptions.topK;
	if (requestOptions.maxTokens !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestOptions.maxTokens;
	if (requestOptions.stopSequences && requestOptions.stopSequences.length > 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestOptions.stopSequences;
	if (requestOptions.frequencyPenalty !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_FREQUENCY_PENALTY] = requestOptions.frequencyPenalty;
	if (requestOptions.presencePenalty !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_PRESENCE_PENALTY] = requestOptions.presencePenalty;
	if (requestOptions.choiceCount !== void 0 && requestOptions.choiceCount > 1) attrs[require_semconv.ATTR_GEN_AI_REQUEST_CHOICE_COUNT] = requestOptions.choiceCount;
	if (requestOptions.seed !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_SEED] = requestOptions.seed;
	if (requestOptions.stream) attrs[require_semconv.ATTR_GEN_AI_REQUEST_STREAM] = requestOptions.stream;
	if (requestOptions.reasoningLevel !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_REASONING_LEVEL] = requestOptions.reasoningLevel;
	return attrs;
}
/**
* Extract OpenTelemetry span attributes from GenAI agent request options.
*
* @param requestOptions - Optional agent request options to extract attributes from.
* @param includeStream - Whether to extract `gen_ai.request.stream` (true for remote client agent spans).
* @returns Attributes object populated with GenAI agent request semantic conventions.
*/
function getAgentRequestOptionsAttributes(requestOptions, includeStream = false) {
	const attrs = {};
	if (!requestOptions) return attrs;
	if (requestOptions.temperature !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_TEMPERATURE] = requestOptions.temperature;
	if (requestOptions.topP !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_TOP_P] = requestOptions.topP;
	if (requestOptions.maxTokens !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_MAX_TOKENS] = requestOptions.maxTokens;
	if (requestOptions.stopSequences && requestOptions.stopSequences.length > 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES] = requestOptions.stopSequences;
	if (requestOptions.frequencyPenalty !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_FREQUENCY_PENALTY] = requestOptions.frequencyPenalty;
	if (requestOptions.presencePenalty !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_PRESENCE_PENALTY] = requestOptions.presencePenalty;
	if (requestOptions.choiceCount !== void 0 && requestOptions.choiceCount > 1) attrs[require_semconv.ATTR_GEN_AI_REQUEST_CHOICE_COUNT] = requestOptions.choiceCount;
	if (requestOptions.seed !== void 0) attrs[require_semconv.ATTR_GEN_AI_REQUEST_SEED] = requestOptions.seed;
	if (includeStream && "stream" in requestOptions && requestOptions.stream === true) attrs[require_semconv.ATTR_GEN_AI_REQUEST_STREAM] = true;
	return attrs;
}
/**
* Merge a partial token usage details update into the previously recorded usage.
*
* Only fields that are defined in `update` overwrite existing values. The nested
* `tokenUsageByModality` is recursively merged using {@link mergeTokenUsage}.
*
* @param existing - Previously recorded usage details, if any.
* @param update - New (possibly partial) usage details.
* @returns A new merged {@link TokenUsageDetails} object.
*/
function mergeTokenUsageDetails(existing, update) {
	const merged = { ...existing };
	for (const key of Object.keys(update)) if (key === "tokenUsageByModality") {
		if (update.tokenUsageByModality !== void 0) merged.tokenUsageByModality = mergeTokenUsage(existing?.tokenUsageByModality, update.tokenUsageByModality);
	} else {
		const val = update[key];
		if (val !== void 0) merged[key] = val;
	}
	return merged;
}
/**
* Merge a partial token usage update into the previously recorded usage.
*
* Only fields that are defined in `update` overwrite the existing values, so
* usage reported incrementally (e.g. input tokens at stream start and output
* tokens at stream end) accumulates instead of being replaced. This mirrors the
* behavior of span attributes, which are only set for defined values and can
* never be removed once set.
*
* @param existing - Previously recorded usage, if any.
* @param update - New (possibly partial) usage values.
* @returns A new merged {@link TokenUsageByModality} object.
*/
function mergeTokenUsage(existing, update) {
	const merged = { ...existing };
	for (const key of Object.keys(update)) setIfDefined(merged, key, update[key]);
	return merged;
}
/**
* Assign `value` to `target[key]` unless it is `undefined`.
*
* The generic key keeps the assignment type-safe across fields of different types.
*/
function setIfDefined(target, key, value) {
	if (value !== void 0) target[key] = value;
}
/**
* Sum the defined, non-negative counts across modalities.
*
* Returns `undefined` when no such count exists, so that a missing value is
* never treated as `0`. Negative counts are ignored; an explicit `0` is kept.
*
* @param tokenCounts - Token counts keyed by modality, if any.
* @returns The total, or `undefined` if there is nothing to sum.
*/
function sumTokenCountsAcrossModalities(tokenCounts) {
	if (!tokenCounts) return;
	let sum;
	for (const count of Object.values(tokenCounts)) if (count !== void 0 && count >= 0) sum = (sum ?? 0) + count;
	return sum;
}
/**
* Infer missing modality token counts as the 'unknown' modality.
*
* For each token category (input, output, cache read, cache write):
* - If the total count is present and the corresponding {@link TokenUsageByModality}
*   field is not explicitly provided, the entire count is attributed to the 'unknown' modality.
* - If the corresponding {@link TokenUsageByModality} field is provided, but the sum of counts
*   across all defined modalities is less than the total count, the missing difference is
*   inferred as the 'unknown' modality.
*
* The caller-supplied object is not modified.
*
* @param usage - Token usage details with total counts and optional modality breakdown.
* @returns A new {@link TokenUsageDetails} object with missing modality counts inferred.
*/
function inferMissingModalityCounts(usage) {
	const inputTokens = inferModalityCount(usage.inputTokenCount, usage.tokenUsageByModality?.inputTokens);
	const outputTokens = inferModalityCount(usage.outputTokenCount, usage.tokenUsageByModality?.outputTokens);
	const cacheReadTokens = inferModalityCount(usage.cacheReadTokenCount, usage.tokenUsageByModality?.cacheReadTokens);
	const cacheWriteTokens = inferModalityCount(usage.cacheWriteTokenCount, usage.tokenUsageByModality?.cacheWriteTokens);
	if (!(inputTokens !== void 0 || outputTokens !== void 0 || cacheReadTokens !== void 0 || cacheWriteTokens !== void 0)) return { ...usage };
	const tokenUsageByModality = { ...usage.tokenUsageByModality };
	if (inputTokens !== void 0) tokenUsageByModality.inputTokens = inputTokens;
	if (outputTokens !== void 0) tokenUsageByModality.outputTokens = outputTokens;
	if (cacheReadTokens !== void 0) tokenUsageByModality.cacheReadTokens = cacheReadTokens;
	if (cacheWriteTokens !== void 0) tokenUsageByModality.cacheWriteTokens = cacheWriteTokens;
	return {
		...usage,
		tokenUsageByModality
	};
}
/**
* Infer missing modality token counts for a single category.
*
* @param count - The total count for this category, if reported.
* @param existing - The existing modality breakdown, if reported.
* @returns The updated modality breakdown with missing counts attributed to 'unknown',
*   or `existing` if no count was reported or the existing sum already covers the count.
*/
function inferModalityCount(count, existing) {
	if (count === void 0 || count < 0) return existing;
	if (!existing) return { unknown: count };
	const sum = sumTokenCountsAcrossModalities(existing) ?? 0;
	if (sum < count) {
		const missing = count - sum;
		return {
			...existing,
			unknown: (existing.unknown ?? 0) + missing
		};
	}
	return existing;
}
exports.formatInputMessages = formatInputMessages;
exports.formatOutputMessages = formatOutputMessages;
exports.formatSystemInstructions = formatSystemInstructions;
exports.formatToolDefinitions = formatToolDefinitions;
exports.getAgentRequestOptionsAttributes = getAgentRequestOptionsAttributes;
exports.getErrorType = getErrorType;
exports.getRequestOptionsAttributes = getRequestOptionsAttributes;
exports.inferMissingModalityCounts = inferMissingModalityCounts;
exports.mergeTokenUsage = mergeTokenUsage;
exports.mergeTokenUsageDetails = mergeTokenUsageDetails;
exports.serializeContent = serializeContent;
exports.sumTokenCountsAcrossModalities = sumTokenCountsAcrossModalities;

//# sourceMappingURL=utils.cjs.map