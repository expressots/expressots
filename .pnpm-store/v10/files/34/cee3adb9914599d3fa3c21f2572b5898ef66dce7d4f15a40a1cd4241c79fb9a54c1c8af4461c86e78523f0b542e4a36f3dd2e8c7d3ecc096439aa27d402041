"use strict";
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
/**
* Dns instrumentation for Opentelemetry
*/
var DnsInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("dns", ["*"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.lookup)) this._unwrap(moduleExports, "lookup");
			this._wrap(moduleExports, "lookup", this._getLookup());
			this._wrap(moduleExports.promises, "lookup", this._getLookup());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports, "lookup");
			this._unwrap(moduleExports.promises, "lookup");
		}), new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("dns/promises", ["*"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.lookup)) this._unwrap(moduleExports, "lookup");
			this._wrap(moduleExports, "lookup", this._getLookup());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports, "lookup");
		})];
	}
	/**
	* Get the patched lookup function
	*/
	_getLookup() {
		return (original) => {
			const patchedLookup = this._getPatchLookupFunction(original);
			for (const symbol of Object.getOwnPropertySymbols(original)) {
				const descriptor = Object.getOwnPropertyDescriptor(original, symbol);
				if (descriptor !== void 0) Object.defineProperty(patchedLookup, symbol, descriptor);
			}
			return patchedLookup;
		};
	}
	/**
	* Creates spans for lookup operations, restoring spans' context if applied.
	*/
	_getPatchLookupFunction(original) {
		const plugin = this;
		return function patchedLookup(hostname, ...args) {
			if (require_utils.isIgnored(hostname, plugin.getConfig().ignoreHostnames, (e) => _opentelemetry_api.diag.error("caught ignoreHostname error: ", e))) return original.apply(this, [hostname, ...args]);
			const argsCount = args.length;
			_opentelemetry_api.diag.debug("wrap lookup callback function and starts span");
			const name = require_utils.getOperationName("lookup");
			const span = plugin.tracer.startSpan(name, { kind: _opentelemetry_api.SpanKind.CLIENT });
			const originalCallback = args[argsCount - 1];
			if (typeof originalCallback === "function") {
				args[argsCount - 1] = plugin._wrapLookupCallback(originalCallback, span);
				return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [hostname, ...args]), (error) => {
					if (error != null) {
						require_utils.setError(error, span);
						span.end();
					}
				});
			} else {
				const promise = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [hostname, ...args]), (error) => {
					if (error != null) {
						require_utils.setError(error, span);
						span.end();
					}
				});
				promise.then((result) => {
					require_utils.setLookupAttributes(span, result);
					span.end();
				}, (e) => {
					require_utils.setError(e, span);
					span.end();
				});
				return promise;
			}
		};
	}
	/**
	* Wrap lookup callback function
	*/
	_wrapLookupCallback(original, span) {
		return function wrappedLookupCallback(err, address, family) {
			_opentelemetry_api.diag.debug("executing wrapped lookup callback function");
			if (err !== null) require_utils.setError(err, span);
			else require_utils.setLookupAttributes(span, address, family);
			span.end();
			_opentelemetry_api.diag.debug("executing original lookup callback function");
			return original.apply(this, arguments);
		};
	}
};
exports.DnsInstrumentation = DnsInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map