let _opentelemetry_api = require("@opentelemetry/api");
const require_Aggregation = require("./Aggregation.cjs");
const require_AttributesProcessor = require("./AttributesProcessor.cjs");
// src/view/ViewRegistry.ts
var ViewRegistry = class {
	_registeredViews = [];
	_viewMatchingMode;
	constructor(viewMatchingMode = "independent") {
		if (viewMatchingMode !== "independent" && viewMatchingMode !== "composable") {
			_opentelemetry_api.diag.warn(`Unsupported viewMatchingMode "${String(viewMatchingMode)}", falling back to "independent"`);
			this._viewMatchingMode = "independent";
		} else this._viewMatchingMode = viewMatchingMode;
	}
	addView(view) {
		this._registeredViews.push(view);
	}
	findViews(instrument, meter) {
		const views = this._registeredViews.filter((registeredView) => {
			return this._matchInstrument(registeredView.instrumentSelector, instrument) && this._matchMeter(registeredView.meterSelector, meter);
		});
		if (this._viewMatchingMode === "composable" && views.length > 1) return this._composeViews(views);
		return views;
	}
	_composeViews(matchingViews) {
		const configuredNames = /* @__PURE__ */ new Map();
		for (const view of matchingViews) if (view.name != null) configuredNames.set(view.name.toLowerCase(), view.name);
		if (configuredNames.size === 0) return [this._composeStreamGroup(void 0, matchingViews)];
		const composed = [];
		for (const [canonicalName, targetName] of configuredNames) {
			const group = matchingViews.filter((view) => view.name == null || view.name.toLowerCase() === canonicalName);
			composed.push(this._composeStreamGroup(targetName, group));
		}
		return composed;
	}
	_composeStreamGroup(targetName, group) {
		let description;
		let aggregation = require_Aggregation.DEFAULT_AGGREGATION;
		let aggregationCardinalityLimit;
		const attributesProcessors = [];
		for (const view of group) {
			if (view.description != null) description = view.description;
			if (view.hasExplicitAggregation) aggregation = view.aggregation;
			if (view.aggregationCardinalityLimit != null) aggregationCardinalityLimit = view.aggregationCardinalityLimit;
			if (view.attributesProcessors != null) attributesProcessors.push(...view.attributesProcessors);
		}
		let attributesProcessor;
		if (attributesProcessors.length === 0) attributesProcessor = require_AttributesProcessor.createNoopAttributesProcessor();
		else if (attributesProcessors.length === 1) attributesProcessor = attributesProcessors[0];
		else attributesProcessor = require_AttributesProcessor.createMultiAttributesProcessor(attributesProcessors);
		return {
			name: targetName,
			description,
			aggregation,
			attributesProcessor,
			aggregationCardinalityLimit
		};
	}
	_matchInstrument(selector, instrument) {
		return (selector.getType() === void 0 || instrument.type === selector.getType()) && selector.getNameFilter().match(instrument.name) && selector.getUnitFilter().match(instrument.unit);
	}
	_matchMeter(selector, meter) {
		return selector.getNameFilter().match(meter.name) && (meter.version === void 0 || selector.getVersionFilter().match(meter.version)) && (meter.schemaUrl === void 0 || selector.getSchemaUrlFilter().match(meter.schemaUrl));
	}
};
exports.ViewRegistry = ViewRegistry;

//# sourceMappingURL=ViewRegistry.cjs.map