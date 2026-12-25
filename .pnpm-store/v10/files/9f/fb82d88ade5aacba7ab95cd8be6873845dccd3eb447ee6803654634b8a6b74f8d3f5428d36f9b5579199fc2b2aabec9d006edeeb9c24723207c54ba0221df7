import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { RedisInstrumentationV2_V3 } from "./v2-v3/instrumentation.mjs";
import { RedisInstrumentationV4_V5 } from "./v4-v5/instrumentation.mjs";
import { InstrumentationBase } from "@opentelemetry/instrumentation";
// src/redis.ts
/** @knipignore */
const DEFAULT_CONFIG = { requireParentSpan: false };
var RedisInstrumentation = class extends InstrumentationBase {
	instrumentationV2_V3;
	instrumentationV4_V5;
	initialized = false;
	constructor(config = {}) {
		const resolvedConfig = {
			...DEFAULT_CONFIG,
			...config
		};
		super(PACKAGE_NAME, PACKAGE_VERSION, resolvedConfig);
		this.instrumentationV2_V3 = new RedisInstrumentationV2_V3(this.getConfig());
		this.instrumentationV4_V5 = new RedisInstrumentationV4_V5(this.getConfig());
		this.initialized = true;
	}
	setConfig(config = {}) {
		const newConfig = {
			...DEFAULT_CONFIG,
			...config
		};
		super.setConfig(newConfig);
		if (!this.initialized) return;
		this.instrumentationV2_V3.setConfig(newConfig);
		this.instrumentationV4_V5.setConfig(newConfig);
	}
	init() {}
	getModuleDefinitions() {
		return [...this.instrumentationV2_V3.getModuleDefinitions(), ...this.instrumentationV4_V5.getModuleDefinitions()];
	}
	setTracerProvider(tracerProvider) {
		super.setTracerProvider(tracerProvider);
		if (!this.initialized) return;
		this.instrumentationV2_V3.setTracerProvider(tracerProvider);
		this.instrumentationV4_V5.setTracerProvider(tracerProvider);
	}
	enable() {
		super.enable();
		if (!this.initialized) return;
		this.instrumentationV2_V3.enable();
		this.instrumentationV4_V5.enable();
	}
	disable() {
		super.disable();
		if (!this.initialized) return;
		this.instrumentationV2_V3.disable();
		this.instrumentationV4_V5.disable();
	}
};
export { RedisInstrumentation };

//# sourceMappingURL=redis.mjs.map