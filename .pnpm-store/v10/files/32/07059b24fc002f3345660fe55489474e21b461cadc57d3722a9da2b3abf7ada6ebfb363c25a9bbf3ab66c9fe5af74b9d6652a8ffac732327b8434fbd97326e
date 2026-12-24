const require_Aggregation = require("./Aggregation.cjs");
// src/view/AggregationOption.ts
let AggregationType = /* @__PURE__ */ function(AggregationType) {
	AggregationType[AggregationType["DEFAULT"] = 0] = "DEFAULT";
	AggregationType[AggregationType["DROP"] = 1] = "DROP";
	AggregationType[AggregationType["SUM"] = 2] = "SUM";
	AggregationType[AggregationType["LAST_VALUE"] = 3] = "LAST_VALUE";
	AggregationType[AggregationType["EXPLICIT_BUCKET_HISTOGRAM"] = 4] = "EXPLICIT_BUCKET_HISTOGRAM";
	AggregationType[AggregationType["EXPONENTIAL_HISTOGRAM"] = 5] = "EXPONENTIAL_HISTOGRAM";
	return AggregationType;
}({});
function toAggregation(option) {
	switch (option.type) {
		case 0: return require_Aggregation.DEFAULT_AGGREGATION;
		case 1: return require_Aggregation.DROP_AGGREGATION;
		case 2: return require_Aggregation.SUM_AGGREGATION;
		case 3: return require_Aggregation.LAST_VALUE_AGGREGATION;
		case 5: {
			const expOption = option;
			return new require_Aggregation.ExponentialHistogramAggregation(expOption.options?.maxSize, expOption.options?.recordMinMax);
		}
		case 4: {
			const expOption = option;
			if (expOption.options == null) return require_Aggregation.HISTOGRAM_AGGREGATION;
			else return new require_Aggregation.ExplicitBucketHistogramAggregation(expOption.options?.boundaries, expOption.options?.recordMinMax);
		}
		default: throw new Error("Unsupported Aggregation");
	}
}
exports.AggregationType = AggregationType;
exports.toAggregation = toAggregation;

//# sourceMappingURL=AggregationOption.cjs.map