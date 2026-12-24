import { BaseInvocation } from "./invocations/base.cjs";
/**
 * Structural type for asynchronous stream objects.
 */
export type AsyncStream<TChunk> = AsyncIterable<TChunk>;
/**
 * Options for wrapping an async stream with telemetry.
 *
 * @experimental This interface is experimental and subject to change.
 */
export interface AsyncStreamWrapperOptions<TChunk> {
  /** The active invocation owning the stream lifecycle. */
  invocation: BaseInvocation;
  /** Hook called for each stream chunk. */
  onChunk?: (chunk: TChunk) => void | Promise<void>;
  /** Hook called when the stream ends or is closed cleanly. */
  onEnd?: () => void | Promise<void>;
  /** Hook called when the stream encounters an error. */
  onError?: (error: unknown) => void | Promise<void>;
}
//# sourceMappingURL=stream.d.cts.map