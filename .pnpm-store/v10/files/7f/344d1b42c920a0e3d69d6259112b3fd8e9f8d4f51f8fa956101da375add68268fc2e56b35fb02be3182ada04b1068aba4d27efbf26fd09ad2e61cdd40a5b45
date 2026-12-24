let _opentelemetry_api = require("@opentelemetry/api");
// src/state/MultiWritableMetricStorage.ts
/**
* Internal interface.
*/
var MultiMetricStorage = class {
	_backingStorages;
	hasAttributeProcessor;
	constructor(backingStorages) {
		this._backingStorages = backingStorages;
		this.hasAttributeProcessor = backingStorages.some((s) => s.hasAttributeProcessor);
	}
	record(value, attributes, context, recordTime) {
		if (this.hasAttributeProcessor && context === void 0) context = _opentelemetry_api.context.active();
		const storages = this._backingStorages;
		for (let i = 0; i < storages.length; i++) storages[i].record(value, attributes, context, recordTime);
	}
};
exports.MultiMetricStorage = MultiMetricStorage;

//# sourceMappingURL=MultiWritableMetricStorage.cjs.map