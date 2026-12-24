// src/platform/node/RandomIdGenerator.ts
const SPAN_ID_BYTES = 8;
const TRACE_ID_BYTES = 16;
var RandomIdGenerator = class {
	/**
	* Returns a random 16-byte trace ID formatted/encoded as a 32 lowercase hex
	* characters corresponding to 128 bits.
	*/
	generateTraceId() {
		return generateId(TRACE_ID_VIEW);
	}
	/**
	* Returns a random 8-byte span ID formatted/encoded as a 16 lowercase hex
	* characters corresponding to 64 bits.
	*/
	generateSpanId() {
		return generateId(SPAN_ID_VIEW);
	}
};
const SHARED_WORDS = new Uint32Array(TRACE_ID_BYTES / 4);
const SHARED_BUFFER = Buffer.from(SHARED_WORDS.buffer);
const TRACE_ID_VIEW = new Uint8Array(SHARED_WORDS.buffer, 0, TRACE_ID_BYTES);
const SPAN_ID_VIEW = new Uint8Array(SHARED_WORDS.buffer, 0, SPAN_ID_BYTES);
const HAS_TO_HEX = typeof TRACE_ID_VIEW.toHex === "function";
function generateId(view) {
	const bytes = view.length;
	let anyNonZero = 0;
	for (let i = 0; i < bytes / 4; i++) anyNonZero |= SHARED_WORDS[i] = Math.random() * 2 ** 32 >>> 0;
	if (anyNonZero === 0) view[bytes - 1] = 1;
	return HAS_TO_HEX ? view.toHex() : SHARED_BUFFER.toString("hex", 0, bytes);
}
exports.RandomIdGenerator = RandomIdGenerator;

//# sourceMappingURL=RandomIdGenerator.cjs.map