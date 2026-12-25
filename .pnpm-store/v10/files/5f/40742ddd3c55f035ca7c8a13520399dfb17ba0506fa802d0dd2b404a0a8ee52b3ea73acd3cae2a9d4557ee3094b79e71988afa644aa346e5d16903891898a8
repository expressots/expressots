import { getOperationName, isIgnored, setError, setLookupAttributes } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SpanKind, diag } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
// src/instrumentation.ts
/** @knipignore */
/**
* Dns instrumentation for Opentelemetry
*/
var DnsInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("dns", ["*"], (moduleExports) => {
			if (isWrapped(moduleExports.lookup)) this._unwrap(moduleExports, "lookup");
			this._wrap(moduleExports, "lookup", this._getLookup());
			this._wrap(moduleExports.promises, "lookup", this._getLookup());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports, "lookup");
			this._unwrap(moduleExports.promises, "lookup");
		}), new InstrumentationNodeModuleDefinition("dns/promises", ["*"], (moduleExports) => {
			if (isWrapped(moduleExports.lookup)) this._unwrap(moduleExports, "lookup");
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
			if (isIgnored(hostname, plugin.getConfig().ignoreHostnames, (e) => diag.error("caught ignoreHostname error: ", e))) return original.apply(this, [hostname, ...args]);
			const argsCount = args.length;
			diag.debug("wrap lookup callback function and starts span");
			const name = getOperationName("lookup");
			const span = plugin.tracer.startSpan(name, { kind: SpanKind.CLIENT });
			const originalCallback = args[argsCount - 1];
			if (typeof originalCallback === "function") {
				args[argsCount - 1] = plugin._wrapLookupCallback(originalCallback, span);
				return safeExecuteInTheMiddle(() => original.apply(this, [hostname, ...args]), (error) => {
					if (error != null) {
						setError(error, span);
						span.end();
					}
				});
			} else {
				const promise = safeExecuteInTheMiddle(() => original.apply(this, [hostname, ...args]), (error) => {
					if (error != null) {
						setError(error, span);
						span.end();
					}
				});
				promise.then((result) => {
					setLookupAttributes(span, result);
					span.end();
				}, (e) => {
					setError(e, span);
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
			diag.debug("executing wrapped lookup callback function");
			if (err !== null) setError(err, span);
			else setLookupAttributes(span, address, family);
			span.end();
			diag.debug("executing original lookup callback function");
			return original.apply(this, arguments);
		};
	}
};
export { DnsInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map