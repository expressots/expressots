const require_Predicate = require("./Predicate.cjs");
// src/view/MeterSelector.ts
var MeterSelector = class {
	_nameFilter;
	_versionFilter;
	_schemaUrlFilter;
	constructor(criteria) {
		this._nameFilter = new require_Predicate.ExactPredicate(criteria?.name);
		this._versionFilter = new require_Predicate.ExactPredicate(criteria?.version);
		this._schemaUrlFilter = new require_Predicate.ExactPredicate(criteria?.schemaUrl);
	}
	getNameFilter() {
		return this._nameFilter;
	}
	/**
	* TODO: semver filter? no spec yet.
	*/
	getVersionFilter() {
		return this._versionFilter;
	}
	getSchemaUrlFilter() {
		return this._schemaUrlFilter;
	}
};
exports.MeterSelector = MeterSelector;

//# sourceMappingURL=MeterSelector.cjs.map