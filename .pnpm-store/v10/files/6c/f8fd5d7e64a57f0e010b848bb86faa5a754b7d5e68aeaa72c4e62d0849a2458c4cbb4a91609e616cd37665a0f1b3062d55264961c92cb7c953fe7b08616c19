"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/environment-variables.ts
/**
* Environment variable controlling capture of GenAI content (prompts,
* completions, system instructions, tool definitions, tool call arguments and
* results, etc.).
*/
const ENV_GENAI_CAPTURE_CONTENT = "OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT";
/**
* Parse an arbitrary input value into a valid ContentCaptureMode.
*
* Parses values case-insensitively per GenAI semantic conventions. Currently
* supports `'no_content'` and `'span_only'`; unrecognized or invalid values
* log a warning and default to `'no_content'`.
*
* @experimental This function is experimental and subject to change.
*/
function parseContentCaptureMode(value, diagLogger = _opentelemetry_api.diag) {
	if (value === void 0 || value === null) return "no_content";
	if (typeof value !== "string") {
		diagLogger.warn("Invalid GenAI content capture mode; defaulting to no_content");
		return "no_content";
	}
	switch (value.trim().toLowerCase()) {
		case "span_only": return "span_only";
		case "no_content":
		case "": return "no_content";
		default:
			diagLogger.warn("Invalid GenAI content capture mode; defaulting to no_content");
			return "no_content";
	}
}
/**
* Resolve the effective {@link ContentCaptureMode} from explicit configuration
* and the `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` environment variable.
*
* Instrumentations that already use `TelemetryHandler` should prefer
* `handler.getContentCaptureMode()` / `handler.shouldCaptureContent()` (or
* `invocation.shouldCaptureContent()` inside an active invocation), which
* caches parsed environment lookups and deduplicates invalid-value warnings.
*
* Use this standalone helper for instrumentations or code paths that need the
* standard content-capture resolution without instantiating a
* `TelemetryHandler` (for example, unmigrated span paths that manage their own
* tracer and meter, or checks performed before a handler is created).
*
* Precedence:
* 1. Explicit programmatic configuration (`configVal !== undefined`), enabling
*    per-instrumentation overrides (for example, opting a single
*    instrumentation out with `'no_content'` while the env var is
*    `'SPAN_ONLY'`).
* 2. `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT`, evaluated dynamically and
*    parsed case-insensitively.
* 3. Default `'no_content'`.
*
* @param configVal Optional explicit `captureContent` value from instrumentation config.
* @param diagLogger Diagnostic logger for invalid-value warnings (defaults to global `diag`).
* @experimental This function is experimental and subject to change.
*/
function getContentCaptureMode(configVal, diagLogger = _opentelemetry_api.diag) {
	if (configVal !== void 0) return parseContentCaptureMode(configVal, diagLogger);
	const envVal = (0, _opentelemetry_core.getStringFromEnv)(ENV_GENAI_CAPTURE_CONTENT);
	if (envVal !== void 0) return parseContentCaptureMode(envVal, diagLogger);
	return "no_content";
}
exports.ENV_GENAI_CAPTURE_CONTENT = ENV_GENAI_CAPTURE_CONTENT;
exports.getContentCaptureMode = getContentCaptureMode;
exports.parseContentCaptureMode = parseContentCaptureMode;

//# sourceMappingURL=environment-variables.cjs.map