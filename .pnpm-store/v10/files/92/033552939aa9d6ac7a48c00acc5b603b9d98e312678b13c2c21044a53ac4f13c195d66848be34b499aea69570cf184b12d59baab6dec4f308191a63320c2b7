import { instrumentationScopeId } from "../utils.mjs";
import { ViewRegistry } from "../view/ViewRegistry.mjs";
import { MeterSharedState } from "./MeterSharedState.mjs";
import { toAggregation } from "../view/AggregationOption.mjs";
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
		this.viewRegistry = new ViewRegistry(viewMatchingMode);
	}
	getMeterSharedState(instrumentationScope) {
		const id = instrumentationScopeId(instrumentationScope);
		let meterSharedState = this.meterSharedStates.get(id);
		if (meterSharedState == null) {
			meterSharedState = new MeterSharedState(this, instrumentationScope);
			this.meterSharedStates.set(id, meterSharedState);
		}
		return meterSharedState;
	}
	selectAggregations(instrumentType) {
		const result = [];
		for (const collector of this.metricCollectors) result.push([collector, toAggregation(collector.selectAggregation(instrumentType))]);
		return result;
	}
};
export { MeterProviderSharedState };

//# sourceMappingURL=MeterProviderSharedState.mjs.map