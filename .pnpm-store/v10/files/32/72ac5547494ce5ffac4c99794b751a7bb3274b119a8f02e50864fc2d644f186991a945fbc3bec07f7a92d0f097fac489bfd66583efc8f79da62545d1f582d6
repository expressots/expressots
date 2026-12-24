require("../Sampler.cjs");
// src/sampler/AlwaysRecordSampler.ts
/**
* Creates a sampler that wraps a delegate and upgrades NOT_RECORD decisions to
* RECORD, ensuring all spans are recorded without affecting the sampling rate.
*/
function createAlwaysRecordSampler(delegate) {
	if (!delegate) throw new Error("createAlwaysRecordSampler requires a delegate sampler");
	return {
		shouldSample(context, traceId, spanName, spanKind, attributes, links) {
			const result = delegate.shouldSample(context, traceId, spanName, spanKind, attributes, links);
			if (result.decision === 0) return {
				decision: 1,
				attributes: result.attributes,
				traceState: result.traceState
			};
			return result;
		},
		toString() {
			return `AlwaysRecordSampler{${delegate.toString()}}`;
		}
	};
}
exports.createAlwaysRecordSampler = createAlwaysRecordSampler;

//# sourceMappingURL=AlwaysRecordSampler.cjs.map