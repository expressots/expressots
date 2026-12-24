import { Tracer, TracerProvider as TracerProvider$1 } from "@opentelemetry/api";
import { ForceFlushOptions, TracerProviderOptions } from "./types.cjs";
import { InspectFn, InspectStylizeOptions, inspectCustom } from "./inspect.cjs";
/**
 * This class represents a basic tracer provider which platform libraries can extend
 */
export declare class TracerProvider implements TracerProvider$1 {
  private readonly _resource;
  private readonly _activeSpanProcessor;
  private readonly _tracerOptions;
  private readonly _tracers;
  constructor(options?: TracerProviderOptions);
  getTracer(name: string, version?: string, options?: {
    schemaUrl?: string;
  }): Tracer;
  forceFlush(options?: ForceFlushOptions): Promise<void>;
  shutdown(): Promise<void>;
  [inspectCustom](depth: number, options: InspectStylizeOptions | undefined, inspect: InspectFn | undefined): unknown;
}
//# sourceMappingURL=TracerProvider.d.cts.map