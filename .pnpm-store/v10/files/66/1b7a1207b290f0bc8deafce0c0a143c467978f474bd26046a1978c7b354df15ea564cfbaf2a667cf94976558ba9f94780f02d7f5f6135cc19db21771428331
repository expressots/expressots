import { setMetricInstruments } from "./metricUtils.mjs";
import { getOracleTelemetryTraceHandlerClass } from "./OracleTelemetryTraceHandler.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
// src/instrumentation.ts
/** @knipignore */
function extractModuleExports(module) {
	return module[Symbol.toStringTag] === "Module" ? module.default : module;
}
var OracleInstrumentation = class extends InstrumentationBase {
	_tmHandler;
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	_updateMetricInstruments() {
		setMetricInstruments(this.meter);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("oracledb", [">= 6.7 < 27"], (moduleExports) => {
			if (!moduleExports) return;
			const oracledbMod = extractModuleExports(moduleExports);
			if (this._tmHandler) {
				oracledbMod.traceHandler.setTraceInstance();
				this._tmHandler = null;
			}
			const config = this.getConfig();
			const thClass = getOracleTelemetryTraceHandlerClass(oracledbMod);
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
export { OracleInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map