"use strict";
const require_version = require("./version.cjs");
const require_instrumentation = require("./v2-v3/instrumentation.cjs");
const require_instrumentation$1 = require("./v4-v5/instrumentation.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/redis.ts
/** @knipignore */
const DEFAULT_CONFIG = { requireParentSpan: false };
var RedisInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	instrumentationV2_V3;
	instrumentationV4_V5;
	initialized = false;
	constructor(config = {}) {
		const resolvedConfig = {
			...DEFAULT_CONFIG,
			...config
		};
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, resolvedConfig);
		this.instrumentationV2_V3 = new require_instrumentation.RedisInstrumentationV2_V3(this.getConfig());
		this.instrumentationV4_V5 = new require_instrumentation$1.RedisInstrumentationV4_V5(this.getConfig());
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
exports.RedisInstrumentation = RedisInstrumentation;

//# sourceMappingURL=redis.cjs.map