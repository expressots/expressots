const require_utils = require("../utils.cjs");
const require_ViewRegistry = require("../view/ViewRegistry.cjs");
const require_MeterSharedState = require("./MeterSharedState.cjs");
const require_AggregationOption = require("../view/AggregationOption.cjs");
// src/state/MeterProviderSharedState.ts
/**
* An internal record for shared meter provider states.
*/
var MeterProviderSharedState = class {
	viewRegistry;
	metricCollectors = [];
	meterSharedStates = /* @__PURE__ */ new Map();
	resource;
	constructor(resource, viewMatchingMode = "independent") {
		this.resource = resource;
		this.viewRegistry = new require_ViewRegistry.ViewRegistry(viewMatchingMode);
	}
	getMeterSharedState(instrumentationScope) {
		const id = require_utils.instrumentationScopeId(instrumentationScope);
		let meterSharedState = this.meterSharedStates.get(id);
		if (meterSharedState == null) {
			meterSharedState = new require_MeterSharedState.MeterSharedState(this, instrumentationScope);
			this.meterSharedStates.set(id, meterSharedState);
		}
		return meterSharedState;
	}
	selectAggregations(instrumentType) {
		const result = [];
		for (const collector of this.metricCollectors) result.push([collector, require_AggregationOption.toAggregation(collector.selectAggregation(instrumentType))]);
		return result;
	}
};
exports.MeterProviderSharedState = MeterProviderSharedState;

//# sourceMappingURL=MeterProviderSharedState.cjs.map