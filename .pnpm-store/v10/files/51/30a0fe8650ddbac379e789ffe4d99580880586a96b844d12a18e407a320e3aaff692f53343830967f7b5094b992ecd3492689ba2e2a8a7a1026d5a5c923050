"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
const MODULE_NAME = "generic-pool";
var GenericPoolInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_isDisabled = false;
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(MODULE_NAME, [">=3.0.0 <4"], (moduleExports) => {
				const Pool = moduleExports.Pool;
				if ((0, _opentelemetry_instrumentation.isWrapped)(Pool.prototype.acquire)) this._unwrap(Pool.prototype, "acquire");
				this._wrap(Pool.prototype, "acquire", this._acquirePatcher.bind(this));
				return moduleExports;
			}, (moduleExports) => {
				const Pool = moduleExports.Pool;
				this._unwrap(Pool.prototype, "acquire");
				return moduleExports;
			}),
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(MODULE_NAME, [">=2.4.0 <3"], (moduleExports) => {
				const Pool = moduleExports.Pool;
				if ((0, _opentelemetry_instrumentation.isWrapped)(Pool.prototype.acquire)) this._unwrap(Pool.prototype, "acquire");
				this._wrap(Pool.prototype, "acquire", this._acquireWithCallbacksPatcher.bind(this));
				return moduleExports;
			}, (moduleExports) => {
				const Pool = moduleExports.Pool;
				this._unwrap(Pool.prototype, "acquire");
				return moduleExports;
			}),
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(MODULE_NAME, [">=2.0.0 <2.4"], (moduleExports) => {
				this._isDisabled = false;
				if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Pool)) this._unwrap(moduleExports, "Pool");
				this._wrap(moduleExports, "Pool", this._poolWrapper.bind(this));
				return moduleExports;
			}, (moduleExports) => {
				this._isDisabled = true;
				return moduleExports;
			})
		];
	}
	_acquirePatcher(original) {
		const instrumentation = this;
		return function wrapped_acquire(...args) {
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan("generic-pool.acquire", {}, parent);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return original.call(this, ...args).then((value) => {
					span.end();
					return value;
				}, (err) => {
					span.recordException(err);
					span.end();
					throw err;
				});
			});
		};
	}
	_poolWrapper(original) {
		const instrumentation = this;
		return function wrapped_pool() {
			const pool = original.apply(this, arguments);
			instrumentation._wrap(pool, "acquire", instrumentation._acquireWithCallbacksPatcher.bind(instrumentation));
			return pool;
		};
	}
	_acquireWithCallbacksPatcher(original) {
		const instrumentation = this;
		return function wrapped_acquire(cb, priority) {
			if (instrumentation._isDisabled) return original.call(this, cb, priority);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan("generic-pool.acquire", {}, parent);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				original.call(this, (err, client) => {
					span.end();
					if (cb) return cb(err, client);
				}, priority);
			});
		};
	}
};
exports.GenericPoolInstrumentation = GenericPoolInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map