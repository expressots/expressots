import { Sampler, SamplingResult } from "../Sampler.cjs";
/** Sampler that samples a given fraction of traces based of trace id deterministically. */
export declare class TraceIdRatioBasedSampler implements Sampler {
  private readonly _ratio;
  private _upperBound;
  constructor(ratio?: number);
  shouldSample(context: unknown, traceId: string): SamplingResult;
  toString(): string;
  private _normalize;
  private _accumulate;
}
//# sourceMappingURL=TraceIdRatioBasedSampler.d.cts.map