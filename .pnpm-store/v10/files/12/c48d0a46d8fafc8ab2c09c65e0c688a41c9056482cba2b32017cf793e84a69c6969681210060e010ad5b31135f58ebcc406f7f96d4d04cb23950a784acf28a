import { ContentCaptureMode } from "./types.cjs";
import { DiagLogger } from "@opentelemetry/api";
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
export declare function getContentCaptureMode(configVal?: ContentCaptureMode, diagLogger?: DiagLogger): ContentCaptureMode;
//# sourceMappingURL=environment-variables.d.cts.map