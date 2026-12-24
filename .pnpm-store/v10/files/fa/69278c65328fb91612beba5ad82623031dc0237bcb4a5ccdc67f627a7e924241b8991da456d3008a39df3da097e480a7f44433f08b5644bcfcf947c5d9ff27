let _opentelemetry_core = require("@opentelemetry/core");
const require_B3MultiPropagator = require("./B3MultiPropagator.cjs");
const require_B3SinglePropagator = require("./B3SinglePropagator.cjs");
require("./constants.cjs");
require("./types.cjs");
// src/B3Propagator.ts
/**
* Propagator that extracts B3 context in both single and multi-header variants,
* with configurable injection format defaulting to B3 single-header. Due to
* the asymmetry in injection and extraction formats this is not suitable to
* be implemented as a composite propagator.
* Based on: https://github.com/openzipkin/b3-propagation
*/
var B3Propagator = class {
	_b3MultiPropagator = new require_B3MultiPropagator.B3MultiPropagator();
	_b3SinglePropagator = new require_B3SinglePropagator.B3SinglePropagator();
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
		if ((0, _opentelemetry_core.isTracingSuppressed)(context)) return;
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
exports.B3Propagator = B3Propagator;

//# sourceMappingURL=B3Propagator.cjs.map