const require_ExponentMapping = require("./ExponentMapping.cjs");
const require_LogarithmMapping = require("./LogarithmMapping.cjs");
const require_types = require("./types.cjs");
// src/aggregator/exponential-histogram/mapping/getMapping.ts
const MIN_SCALE = -10;
const MAX_SCALE = 20;
const PREBUILT_MAPPINGS = Array.from({ length: 31 }, (_, i) => {
	if (i > 10) return new require_LogarithmMapping.LogarithmMapping(i - 10);
	return new require_ExponentMapping.ExponentMapping(i - 10);
});
/**
* getMapping returns an appropriate mapping for the given scale. For scales -10
* to 0 the underlying type will be ExponentMapping. For scales 1 to 20 the
* underlying type will be LogarithmMapping.
* @param scale a number in the range [-10, 20]
* @returns {Mapping}
*/
function getMapping(scale) {
	if (scale > MAX_SCALE || scale < MIN_SCALE) throw new require_types.MappingError(`expected scale >= ${MIN_SCALE} && <= ${MAX_SCALE}, got: ${scale}`);
	return PREBUILT_MAPPINGS[scale + 10];
}
exports.getMapping = getMapping;

//# sourceMappingURL=getMapping.cjs.map