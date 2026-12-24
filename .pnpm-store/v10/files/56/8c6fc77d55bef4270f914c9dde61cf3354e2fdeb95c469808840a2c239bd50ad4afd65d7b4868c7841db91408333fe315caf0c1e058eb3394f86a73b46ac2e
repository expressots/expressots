import { BaseCollector } from "./baseCollector.mjs";
import { ATTR_V8JS_RESOURCE_TYPE, METRIC_V8JS_RESOURCE_ACTIVE } from "../semconv.mjs";
// src/metrics/activeResourcesCollector.ts
var ActiveResourcesCollector = class extends BaseCollector {
	_knownTypes = /* @__PURE__ */ new Set();
	updateMetricInstruments(meter) {
		const activeResources = meter.createObservableGauge(METRIC_V8JS_RESOURCE_ACTIVE, {
			description: "Count of the active resources that are currently keeping the event loop alive.",
			unit: "{resource}"
		});
		meter.addBatchObservableCallback((observableResult) => {
			if (!this._config.enabled) return;
			const data = this.scrape();
			const pdata = {};
			for (const type of data) {
				if (Object.hasOwn(pdata, type)) pdata[type] += 1;
				else pdata[type] = 1;
				this._knownTypes.add(type);
			}
			for (const key of this._knownTypes) observableResult.observe(activeResources, Object.hasOwn(pdata, key) ? pdata[key] : 0, { [ATTR_V8JS_RESOURCE_TYPE]: key });
		}, [activeResources]);
	}
	internalEnable() {}
	internalDisable() {}
	scrape() {
		return process.getActiveResourcesInfo();
	}
};
export { ActiveResourcesCollector };

//# sourceMappingURL=activeResourcesCollector.mjs.map