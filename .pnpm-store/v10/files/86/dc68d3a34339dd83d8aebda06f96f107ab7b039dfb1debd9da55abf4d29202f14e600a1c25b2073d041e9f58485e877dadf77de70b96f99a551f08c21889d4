"use strict";
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
var LruMemoizerInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("lru-memoizer", [">=1.3 <4"], (moduleExports) => {
			const asyncMemoizer = function() {
				const origMemoizer = moduleExports.apply(this, arguments);
				return function() {
					const modifiedArguments = [...arguments];
					const origCallback = modifiedArguments.pop();
					const callbackWithContext = typeof origCallback === "function" ? _opentelemetry_api.context.bind(_opentelemetry_api.context.active(), origCallback) : origCallback;
					modifiedArguments.push(callbackWithContext);
					return origMemoizer.apply(this, modifiedArguments);
				};
			};
			asyncMemoizer.sync = moduleExports.sync;
			return asyncMemoizer;
		}, void 0)];
	}
};
exports.LruMemoizerInstrumentation = LruMemoizerInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map