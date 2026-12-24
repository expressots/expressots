let _opentelemetry_api = require("@opentelemetry/api");
const require_HashMap = require("./state/HashMap.cjs");
const require_Instruments = require("./Instruments.cjs");
// src/ObservableResult.ts
/**
* The class implements {@link ObservableResult} interface.
*/
var ObservableResultImpl = class {
	/**
	* @internal
	*/
	_buffer = new require_HashMap.AttributeHashMap();
	_instrumentName;
	_valueType;
	constructor(instrumentName, valueType) {
		this._instrumentName = instrumentName;
		this._valueType = valueType;
	}
	/**
	* Observe a measurement of the value associated with the given attributes.
	*/
	observe(value, attributes = {}) {
		if (typeof value !== "number") {
			_opentelemetry_api.diag.warn(`non-number value provided to metric ${this._instrumentName}: ${value}`);
			return;
		}
		if (this._valueType === _opentelemetry_api.ValueType.INT && !Number.isInteger(value)) {
			_opentelemetry_api.diag.warn(`INT value type cannot accept a floating-point value for ${this._instrumentName}, ignoring the fractional digits.`);
			value = Math.trunc(value);
			if (!Number.isInteger(value)) return;
		}
		this._buffer.set(attributes, value);
	}
};
/**
* The class implements {@link BatchObservableCallback} interface.
*/
var BatchObservableResultImpl = class {
	/**
	* @internal
	*/
	_buffer = /* @__PURE__ */ new Map();
	/**
	* Observe a measurement of the value associated with the given attributes.
	*/
	observe(metric, value, attributes = {}) {
		if (!require_Instruments.isObservableInstrument(metric)) return;
		let map = this._buffer.get(metric);
		if (map == null) {
			map = new require_HashMap.AttributeHashMap();
			this._buffer.set(metric, map);
		}
		if (typeof value !== "number") {
			_opentelemetry_api.diag.warn(`non-number value provided to metric ${metric._descriptor.name}: ${value}`);
			return;
		}
		if (metric._descriptor.valueType === _opentelemetry_api.ValueType.INT && !Number.isInteger(value)) {
			_opentelemetry_api.diag.warn(`INT value type cannot accept a floating-point value for ${metric._descriptor.name}, ignoring the fractional digits.`);
			value = Math.trunc(value);
			if (!Number.isInteger(value)) return;
		}
		map.set(attributes, value);
	}
};
exports.BatchObservableResultImpl = BatchObservableResultImpl;
exports.ObservableResultImpl = ObservableResultImpl;

//# sourceMappingURL=ObservableResult.cjs.map