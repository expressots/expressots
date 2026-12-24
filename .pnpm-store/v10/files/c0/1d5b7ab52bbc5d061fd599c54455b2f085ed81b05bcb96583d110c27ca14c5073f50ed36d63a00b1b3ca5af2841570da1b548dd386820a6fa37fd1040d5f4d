"use strict";
const require_metricUtils = require("./metricUtils.cjs");
const require_OracleTelemetryTraceHandler = require("./OracleTelemetryTraceHandler.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
function extractModuleExports(module) {
	return module[Symbol.toStringTag] === "Module" ? module.default : module;
}
var OracleInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_tmHandler;
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	_updateMetricInstruments() {
		require_metricUtils.setMetricInstruments(this.meter);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("oracledb", [">= 6.7 < 27"], (moduleExports) => {
			if (!moduleExports) return;
			const oracledbMod = extractModuleExports(moduleExports);
			if (this._tmHandler) {
				oracledbMod.traceHandler.setTraceInstance();
				this._tmHandler = null;
			}
			const config = this.getConfig();
			const thClass = require_OracleTelemetryTraceHandler.getOracleTelemetryTraceHandlerClass(oracledbMod);
			if (thClass) {
				const obj = new thClass(() => this.tracer, config);
				obj.enable();
				oracledbMod.traceHandler.setTraceInstance(obj);
				this._tmHandler = obj;
			}
			return moduleExports;
		}, (moduleExports) => {
			if (this._tmHandler) {
				extractModuleExports(moduleExports).traceHandler.setTraceInstance();
				this._tmHandler = null;
			}
		})];
	}
	setConfig(config = {}) {
		super.setConfig(config);
		this._tmHandler?.setInstrumentConfig(this._config);
	}
};
exports.OracleInstrumentation = OracleInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map