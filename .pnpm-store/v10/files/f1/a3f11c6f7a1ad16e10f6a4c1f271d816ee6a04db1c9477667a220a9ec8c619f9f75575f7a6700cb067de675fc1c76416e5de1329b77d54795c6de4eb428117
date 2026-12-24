const require_ieee754 = require("./ieee754.cjs");
const require_util = require("../util.cjs");
const require_types = require("./types.cjs");
// src/aggregator/exponential-histogram/mapping/ExponentMapping.ts
/**
* ExponentMapping implements exponential mapping functions for
* scales <=0. For scales > 0 LogarithmMapping should be used.
*/
var ExponentMapping = class {
	_shift;
	constructor(scale) {
		this._shift = -scale;
	}
	/**
	* Maps positive floating point values to indexes corresponding to scale
	* @param value
	* @returns {number} index for provided value at the current scale
	*/
	mapToIndex(value) {
		if (value < require_ieee754.MIN_VALUE) return this._minNormalLowerBoundaryIndex();
		return require_ieee754.getNormalBase2(value) + (require_ieee754.isPowerOfTwo(value) ? -1 : 0) >> this._shift;
	}
	/**
	* Returns the lower bucket boundary for the given index for scale
	*
	* @param index
	* @returns {number}
	*/
	lowerBoundary(index) {
		const minIndex = this._minNormalLowerBoundaryIndex();
		if (index < minIndex) throw new require_types.MappingError(`underflow: ${index} is < minimum lower boundary: ${minIndex}`);
		const maxIndex = this._maxNormalLowerBoundaryIndex();
		if (index > maxIndex) throw new require_types.MappingError(`overflow: ${index} is > maximum lower boundary: ${maxIndex}`);
		return require_util.ldexp(1, index << this._shift);
	}
	/**
	* The scale used by this mapping
	* @returns {number}
	*/
	get scale() {
		if (this._shift === 0) return 0;
		return -this._shift;
	}
	_minNormalLowerBoundaryIndex() {
		let index = require_ieee754.MIN_NORMAL_EXPONENT >> this._shift;
		if (this._shift < 2) index--;
		return index;
	}
	_maxNormalLowerBoundaryIndex() {
		return require_ieee754.MAX_NORMAL_EXPONENT >> this._shift;
	}
};
exports.ExponentMapping = ExponentMapping;

//# sourceMappingURL=ExponentMapping.cjs.map