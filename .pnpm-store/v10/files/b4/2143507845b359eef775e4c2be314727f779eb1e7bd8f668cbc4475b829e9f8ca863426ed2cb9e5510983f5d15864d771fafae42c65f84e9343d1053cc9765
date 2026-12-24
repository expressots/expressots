// src/common/protobuf/utils.ts
/**
* Estimate size of a number encoded as varint.
* @param v value to calculate size for
* @returns size in bytes of the varint encoding of the value
*/
function estimateVarintSize(v) {
	if (v < 0) return 10;
	if (v < 128) return 1;
	if (v < 16384) return 2;
	if (v < 2097152) return 3;
	if (v < 268435456) return 4;
	if (v < 0x800000000) return 5;
	if (v < 0x40000000000) return 6;
	if (v < 0x2000000000000) return 7;
	if (v < 0x100000000000000) return 8;
	return 9;
}
exports.estimateVarintSize = estimateVarintSize;

//# sourceMappingURL=utils.cjs.map