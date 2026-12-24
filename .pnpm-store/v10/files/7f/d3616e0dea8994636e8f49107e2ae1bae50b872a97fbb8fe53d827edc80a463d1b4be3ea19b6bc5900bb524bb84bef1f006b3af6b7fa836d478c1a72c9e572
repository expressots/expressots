import "@opentelemetry/core";
import "../InstrumentDescriptor.mjs";
import "./View.mjs";
/**
 * Controls how multiple matching views are applied to an instrument.
 *
 * - `'independent'`: Each matching view creates a separate metric stream
 *   independently of any other views registered for the same matching instrument.
 * - `'composable'`: Matching views are grouped by configured stream `name`
 *   (case-insensitively, with unnamed views applied to every group) and merged
 *   in registration order. `description`, `aggregation` (atomically), and
 *   `aggregationCardinalityLimit` use last-wins precedence, while
 *   `attributesProcessors` are chained in registration order (logical AND for
 *   allow/deny lists).
 *
 * Unsupported runtime values log a warning and fall back to `'independent'`.
 *
 * @experimental This type is experimental and is subject to breaking changes in minor releases.
 */
export type ViewMatchingMode = 'independent' | 'composable';
//# sourceMappingURL=ViewRegistry.d.mts.map