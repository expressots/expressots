import { Meter, MeterOptions, MeterProvider as MeterProvider$1 } from "@opentelemetry/api";
import { Resource } from "@opentelemetry/resources";
import { IMetricReader } from "./export/MetricReader.cjs";
import { ForceFlushOptions, ShutdownOptions } from "./types.cjs";
import { ViewOptions } from "./view/View.cjs";
import { ViewMatchingMode } from "./view/ViewRegistry.cjs";
/**
 * MeterProviderOptions provides an interface for configuring a MeterProvider.
 */
export interface MeterProviderOptions {
  /** Resource associated with metric telemetry  */
  resource?: Resource;
  views?: ViewOptions[];
  readers?: IMetricReader[];
  /**
   * Whether to enable SDK metrics for this meter provider.
   * @experimental This option is experimental and is subject to breaking changes in minor releases.
   */
  sdkMetricsEnabled?: boolean;
  /**
   * Controls how multiple matching views are applied to an instrument.
   *
   * - `'independent'` (default): Each matching view creates a separate metric stream
   *   independently of any other views registered for the same matching instrument.
   * - `'composable'`: Matching views are grouped by configured stream `name`
   *   (case-insensitively, with unnamed views applied to every group) and merged
   *   in registration order: `description`, `aggregation` (atomically), and
   *   `aggregationCardinalityLimit` use last-wins precedence, and
   *   `attributesProcessors` are chained in registration order (logical AND for
   *   allow/deny lists).
   *
   * If an unsupported value is provided at runtime, a warning is logged and
   * `'independent'` is used.
   *
   * @experimental This option is experimental and is subject to breaking changes in minor releases.
   */
  viewMatchingMode?: ViewMatchingMode;
}
/**
 * This class implements the {@link MeterProvider} interface.
 */
export declare class MeterProvider implements MeterProvider$1 {
  private _sharedState;
  private _shutdown;
  constructor(options?: MeterProviderOptions);
  /**
   * Get a meter with the configuration of the MeterProvider.
   */
  getMeter(name: string, version?: string, options?: MeterOptions): Meter;
  /**
   * Shut down the MeterProvider and all registered
   * MetricReaders.
   *
   * Returns a promise which is resolved when all flushes are complete.
   */
  shutdown(options?: ShutdownOptions): Promise<void>;
  /**
   * Notifies all registered MetricReaders to flush any buffered data.
   *
   * Returns a promise which is resolved when all flushes are complete.
   */
  forceFlush(options?: ForceFlushOptions): Promise<void>;
}
//# sourceMappingURL=MeterProvider.d.cts.map