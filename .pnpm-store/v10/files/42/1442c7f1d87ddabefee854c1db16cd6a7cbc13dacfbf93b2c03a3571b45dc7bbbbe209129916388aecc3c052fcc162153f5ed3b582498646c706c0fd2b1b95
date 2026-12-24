"use strict";
const require_inference = require("./invocations/inference.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/stream.ts
/**
* Wrap any async iterable stream in-place with telemetry instrumentation.
*
* Replaces `[Symbol.asyncIterator]` on the stream object to:
* 1. Track stream lifecycle (start -> chunks -> end/error) and complete the active invocation.
* 2. Activate the invocation's span context while advancing the underlying async iterator and executing hooks (`onChunk`, `onEnd`, `onError`), without leaking ended span contexts on post-finalization re-iteration.
* 3. Record stream chunk timing metrics (`time_to_first_chunk` and `time_per_output_chunk`) for inference invocations.
* 4. Invoke telemetry hooks (`onChunk`, `onEnd`, `onError`).
* 5. Preserve the original stream instance identity, prototype (`instanceof`), and SDK members.
*
* @experimental This function is experimental and subject to change.
*/
function wrapAsyncStream(stream, options) {
	const { invocation } = options;
	if ("setStreaming" in invocation && typeof invocation.setStreaming === "function") invocation.setStreaming();
	let isFinalized = false;
	let pendingChunks = Promise.resolve();
	const runWithInvocationContext = (fn) => isFinalized || invocation.isEnded() ? fn() : _opentelemetry_api.context.with(invocation.getContext(), fn);
	const processChunk = async (chunk) => {
		if (options.onChunk && !isFinalized && !invocation.isEnded()) try {
			await _opentelemetry_api.context.with(invocation.getContext(), () => options.onChunk(chunk));
		} catch (err) {
			invocation.getDiag().error("Error in GenAI stream onChunk hook", err);
		}
	};
	/**
	* Finalizes the stream telemetry on successful completion.
	*
	* Guards against duplicate finalization if the stream is ended multiple
	* times, ensuring `onEnd` (and consequently span stopping and final metric
	* recording) runs at most once.
	*/
	const finalizeSuccess = async () => {
		await pendingChunks;
		if (isFinalized || invocation.isEnded()) {
			isFinalized = true;
			return;
		}
		isFinalized = true;
		try {
			if (options.onEnd) await _opentelemetry_api.context.with(invocation.getContext(), () => options.onEnd());
		} catch (err) {
			invocation.getDiag().error("Error in GenAI stream onEnd hook", err);
		} finally {
			invocation.stop();
		}
	};
	/**
	* Finalizes the stream telemetry when an error occurs during iteration.
	*
	* Ensures the error hook is invoked and the active span is marked as failed
	* exactly once, preventing duplicate error recordings if multiple failure paths
	* are encountered.
	*/
	const finalizeFailure = async (error) => {
		await pendingChunks;
		if (isFinalized || invocation.isEnded()) {
			isFinalized = true;
			return;
		}
		isFinalized = true;
		try {
			if (options.onError) await _opentelemetry_api.context.with(invocation.getContext(), () => options.onError(error));
		} catch (err) {
			invocation.getDiag().error("Error in GenAI stream onError hook", err);
		} finally {
			invocation.fail({ exception: error instanceof Error ? error : void 0 });
		}
	};
	const wrapIterator = (iterator) => {
		const originalNext = iterator.next.bind(iterator);
		const originalReturn = typeof iterator.return === "function" ? iterator.return.bind(iterator) : void 0;
		const originalThrow = typeof iterator.throw === "function" ? iterator.throw.bind(iterator) : void 0;
		const advance = async (step) => {
			try {
				const result = await step();
				if (result.done) {
					await finalizeSuccess();
					return result;
				}
				if (isFinalized || invocation.isEnded()) return result;
				const chunkTime = (0, _opentelemetry_core.hrTime)();
				const chunkTask = pendingChunks.then(async () => {
					if (isFinalized || invocation.isEnded()) return;
					await processChunk(result.value);
					if (invocation instanceof require_inference.InferenceInvocation && !isFinalized && !invocation.isEnded()) invocation.recordStreamChunk(chunkTime);
				});
				pendingChunks = chunkTask;
				await chunkTask;
				return result;
			} catch (error) {
				await finalizeFailure(error);
				throw error;
			}
		};
		return {
			async next(...args) {
				return advance(() => runWithInvocationContext(() => originalNext(...args)));
			},
			async return(value) {
				try {
					const result = originalReturn ? await runWithInvocationContext(() => originalReturn(value)) : {
						done: true,
						value
					};
					await finalizeSuccess();
					return result;
				} catch (error) {
					await finalizeFailure(error);
					throw error;
				}
			},
			async throw(error) {
				if (originalThrow) return advance(() => runWithInvocationContext(() => originalThrow(error)));
				try {
					if (originalReturn) await runWithInvocationContext(() => originalReturn());
				} finally {
					await finalizeFailure(error);
				}
				throw error;
			},
			[Symbol.asyncIterator]() {
				return this;
			}
		};
	};
	const originalAsyncIterator = stream[Symbol.asyncIterator];
	const streamAsIterator = stream;
	const wrappedSelfIterator = typeof streamAsIterator.next === "function" ? wrapIterator(streamAsIterator) : void 0;
	if (wrappedSelfIterator) Object.defineProperties(stream, {
		next: {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedSelfIterator.next
		},
		return: {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedSelfIterator.return
		},
		throw: {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedSelfIterator.throw
		}
	});
	Object.defineProperty(stream, Symbol.asyncIterator, {
		configurable: true,
		enumerable: false,
		writable: true,
		value() {
			if (typeof originalAsyncIterator === "function") {
				let iterator;
				try {
					iterator = runWithInvocationContext(() => originalAsyncIterator.call(this));
				} catch (error) {
					finalizeFailure(error);
					throw error;
				}
				if (iterator !== this) return wrapIterator(iterator);
			}
			return wrappedSelfIterator;
		}
	});
	return stream;
}
exports.wrapAsyncStream = wrapAsyncStream;

//# sourceMappingURL=stream.cjs.map