import { isTracingSuppressed } from "@opentelemetry/core";
import { B3MultiPropagator } from "./B3MultiPropagator.mjs";
import { B3SinglePropagator } from "./B3SinglePropagator.mjs";
import "./constants.mjs";
import "./types.mjs";
// src/B3Propagator.ts
/**
* Propagator that extracts B3 context in both single and multi-header variants,
* with configurable injection format defaulting to B3 single-header. Due to
* the asymmetry in injection and extraction formats this is not suitable to
* be implemented as a composite propagator.
* Based on: https://github.com/openzipkin/b3-propagation
*/
var B3Propagator = class {
	_b3MultiPropagator = new B3MultiPropagator();
	_b3SinglePropagator = new B3SinglePropagator();
	_inject;
	_fields;
	constructor(config = {}) {
		if (config.injectEncoding === 1) {
			this._inject = this._b3MultiPropagator.inject;
			this._fields = this._b3MultiPropagator.fields();
		} else {
			this._inject = this._b3SinglePropagator.inject;
			this._fields = this._b3SinglePropagator.fields();
		}
	}
	inject(context, carrier, setter) {
		if (isTracingSuppressed(context)) return;
		this._inject(context, carrier, setter);
	}
	extract(context, carrier, getter) {
		const header = getter.get(carrier, "b3");
		if (Array.isArray(header) ? header[0] : header) return this._b3SinglePropagator.extract(context, carrier, getter);
		else return this._b3MultiPropagator.extract(context, carrier, getter);
	}
	fields() {
		return this._fields;
	}
};
export { B3Propagator };

//# sourceMappingURL=B3Propagator.mjs.map