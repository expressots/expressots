const require_Predicate = require("./Predicate.cjs");
// src/view/InstrumentSelector.ts
var InstrumentSelector = class {
	_nameFilter;
	_type;
	_unitFilter;
	constructor(criteria) {
		this._nameFilter = new require_Predicate.PatternPredicate(criteria?.name ?? "*");
		this._type = criteria?.type;
		this._unitFilter = new require_Predicate.ExactPredicate(criteria?.unit);
	}
	getType() {
		return this._type;
	}
	getNameFilter() {
		return this._nameFilter;
	}
	getUnitFilter() {
		return this._unitFilter;
	}
};
exports.InstrumentSelector = InstrumentSelector;

//# sourceMappingURL=InstrumentSelector.cjs.map