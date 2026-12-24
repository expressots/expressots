"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
const require_constants = require("./constants.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let util = require("util");
// src/instrumentation.ts
/** @knipignore */
/**
* This is important for 2-level functions like `realpath.native` to retain the 2nd-level
* when patching the 1st-level.
*/
function patchedFunctionWithOriginalProperties(patchedFunction, original) {
	return Object.assign(patchedFunction, original);
}
var FsInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("fs", ["*"], (fs) => {
			for (const fName of require_constants.SYNC_FUNCTIONS) {
				const { objectToPatch, functionNameToPatch } = require_utils.indexFs(fs, fName);
				if ((0, _opentelemetry_instrumentation.isWrapped)(objectToPatch[functionNameToPatch])) this._unwrap(objectToPatch, functionNameToPatch);
				this._wrap(objectToPatch, functionNameToPatch, this._patchSyncFunction.bind(this, fName));
			}
			for (const fName of require_constants.CALLBACK_FUNCTIONS) {
				const { objectToPatch, functionNameToPatch } = require_utils.indexFs(fs, fName);
				if ((0, _opentelemetry_instrumentation.isWrapped)(objectToPatch[functionNameToPatch])) this._unwrap(objectToPatch, functionNameToPatch);
				if (fName === "exists") {
					this._wrap(objectToPatch, functionNameToPatch, this._patchExistsCallbackFunction.bind(this, fName));
					continue;
				}
				this._wrap(objectToPatch, functionNameToPatch, this._patchCallbackFunction.bind(this, fName));
			}
			for (const fName of require_constants.PROMISE_FUNCTIONS) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(fs.promises[fName])) this._unwrap(fs.promises, fName);
				this._wrap(fs.promises, fName, this._patchPromiseFunction.bind(this, fName));
			}
			return fs;
		}, (fs) => {
			if (fs === void 0) return;
			for (const fName of require_constants.SYNC_FUNCTIONS) {
				const { objectToPatch, functionNameToPatch } = require_utils.indexFs(fs, fName);
				if ((0, _opentelemetry_instrumentation.isWrapped)(objectToPatch[functionNameToPatch])) this._unwrap(objectToPatch, functionNameToPatch);
			}
			for (const fName of require_constants.CALLBACK_FUNCTIONS) {
				const { objectToPatch, functionNameToPatch } = require_utils.indexFs(fs, fName);
				if ((0, _opentelemetry_instrumentation.isWrapped)(objectToPatch[functionNameToPatch])) this._unwrap(objectToPatch, functionNameToPatch);
			}
			for (const fName of require_constants.PROMISE_FUNCTIONS) if ((0, _opentelemetry_instrumentation.isWrapped)(fs.promises[fName])) this._unwrap(fs.promises, fName);
		}), new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("fs/promises", ["*"], (fsPromises) => {
			for (const fName of require_constants.PROMISE_FUNCTIONS) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(fsPromises[fName])) this._unwrap(fsPromises, fName);
				this._wrap(fsPromises, fName, this._patchPromiseFunction.bind(this, fName));
			}
			return fsPromises;
		}, (fsPromises) => {
			if (fsPromises === void 0) return;
			for (const fName of require_constants.PROMISE_FUNCTIONS) if ((0, _opentelemetry_instrumentation.isWrapped)(fsPromises[fName])) this._unwrap(fsPromises, fName);
		})];
	}
	_patchSyncFunction(functionName, original) {
		const instrumentation = this;
		const patchedFunction = function(...args) {
			const activeContext = _opentelemetry_api.context.active();
			if (!instrumentation._shouldTrace(activeContext)) return original.apply(this, args);
			if (instrumentation._runCreateHook(functionName, { args }) === false) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(activeContext), original, this, ...args);
			const span = instrumentation.tracer.startSpan(`fs ${functionName}`);
			try {
				const res = _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.trace.setSpan(activeContext, span)), original, this, ...args);
				instrumentation._runEndHook(functionName, {
					args,
					span
				});
				return res;
			} catch (error) {
				span.recordException(error);
				span.setStatus({
					message: error.message,
					code: _opentelemetry_api.SpanStatusCode.ERROR
				});
				instrumentation._runEndHook(functionName, {
					args,
					span,
					error
				});
				throw error;
			} finally {
				span.end();
			}
		};
		return patchedFunctionWithOriginalProperties(patchedFunction, original);
	}
	_patchCallbackFunction(functionName, original) {
		const instrumentation = this;
		const patchedFunction = function(...args) {
			const activeContext = _opentelemetry_api.context.active();
			if (!instrumentation._shouldTrace(activeContext)) return original.apply(this, args);
			if (instrumentation._runCreateHook(functionName, { args }) === false) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(activeContext), original, this, ...args);
			const lastIdx = args.length - 1;
			const cb = args[lastIdx];
			if (typeof cb === "function") {
				const span = instrumentation.tracer.startSpan(`fs ${functionName}`);
				args[lastIdx] = _opentelemetry_api.context.bind(activeContext, function(error) {
					if (error) {
						span.recordException(error);
						span.setStatus({
							message: error.message,
							code: _opentelemetry_api.SpanStatusCode.ERROR
						});
					}
					instrumentation._runEndHook(functionName, {
						args,
						span,
						error
					});
					span.end();
					return cb.apply(this, arguments);
				});
				try {
					return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.trace.setSpan(activeContext, span)), original, this, ...args);
				} catch (error) {
					span.recordException(error);
					span.setStatus({
						message: error.message,
						code: _opentelemetry_api.SpanStatusCode.ERROR
					});
					instrumentation._runEndHook(functionName, {
						args,
						span,
						error
					});
					span.end();
					throw error;
				}
			} else return original.apply(this, args);
		};
		return patchedFunctionWithOriginalProperties(patchedFunction, original);
	}
	_patchExistsCallbackFunction(functionName, original) {
		const instrumentation = this;
		const patchedFunction = function(...args) {
			const activeContext = _opentelemetry_api.context.active();
			if (!instrumentation._shouldTrace(activeContext)) return original.apply(this, args);
			if (instrumentation._runCreateHook(functionName, { args }) === false) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(activeContext), original, this, ...args);
			const lastIdx = args.length - 1;
			const cb = args[lastIdx];
			if (typeof cb === "function") {
				const span = instrumentation.tracer.startSpan(`fs ${functionName}`);
				args[lastIdx] = _opentelemetry_api.context.bind(activeContext, function() {
					instrumentation._runEndHook(functionName, {
						args,
						span
					});
					span.end();
					return cb.apply(this, arguments);
				});
				try {
					return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.trace.setSpan(activeContext, span)), original, this, ...args);
				} catch (error) {
					span.recordException(error);
					span.setStatus({
						message: error.message,
						code: _opentelemetry_api.SpanStatusCode.ERROR
					});
					instrumentation._runEndHook(functionName, {
						args,
						span,
						error
					});
					span.end();
					throw error;
				}
			} else return original.apply(this, args);
		};
		const functionWithOriginalProperties = patchedFunctionWithOriginalProperties(patchedFunction, original);
		const promisified = function(path) {
			return new Promise((resolve) => functionWithOriginalProperties(path, resolve));
		};
		Object.defineProperty(promisified, "name", { value: functionName });
		Object.defineProperty(functionWithOriginalProperties, util.promisify.custom, { value: promisified });
		return functionWithOriginalProperties;
	}
	_patchPromiseFunction(functionName, original) {
		const instrumentation = this;
		const patchedFunction = async function(...args) {
			const activeContext = _opentelemetry_api.context.active();
			if (!instrumentation._shouldTrace(activeContext)) return original.apply(this, args);
			if (instrumentation._runCreateHook(functionName, { args }) === false) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(activeContext), original, this, ...args);
			const span = instrumentation.tracer.startSpan(`fs ${functionName}`);
			try {
				const res = await _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.trace.setSpan(activeContext, span)), original, this, ...args);
				instrumentation._runEndHook(functionName, {
					args,
					span
				});
				return res;
			} catch (error) {
				span.recordException(error);
				span.setStatus({
					message: error.message,
					code: _opentelemetry_api.SpanStatusCode.ERROR
				});
				instrumentation._runEndHook(functionName, {
					args,
					span,
					error
				});
				throw error;
			} finally {
				span.end();
			}
		};
		return patchedFunctionWithOriginalProperties(patchedFunction, original);
	}
	_runCreateHook(...args) {
		const { createHook } = this.getConfig();
		if (typeof createHook === "function") try {
			return createHook(...args);
		} catch (e) {
			this._diag.error("caught createHook error", e);
		}
		return true;
	}
	_runEndHook(...args) {
		const { endHook } = this.getConfig();
		if (typeof endHook === "function") try {
			endHook(...args);
		} catch (e) {
			this._diag.error("caught endHook error", e);
		}
	}
	_shouldTrace(context) {
		if ((0, _opentelemetry_core.isTracingSuppressed)(context)) return false;
		const { requireParentSpan } = this.getConfig();
		if (requireParentSpan) {
			if (_opentelemetry_api.trace.getSpan(context) == null) return false;
		}
		return true;
	}
};
exports.FsInstrumentation = FsInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map