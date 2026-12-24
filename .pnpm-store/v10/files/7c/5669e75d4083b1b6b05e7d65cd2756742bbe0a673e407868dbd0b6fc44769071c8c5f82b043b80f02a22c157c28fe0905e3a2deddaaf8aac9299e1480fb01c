"use strict";
// src/metrics/baseCollector.ts
var BaseCollector = class {
	_config = {};
	constructor(config = {}) {
		this._config = config;
	}
	disable() {
		this._config.enabled = false;
		this.internalDisable();
	}
	enable() {
		this._config.enabled = true;
		this.internalEnable();
	}
};
exports.BaseCollector = BaseCollector;

//# sourceMappingURL=baseCollector.cjs.map