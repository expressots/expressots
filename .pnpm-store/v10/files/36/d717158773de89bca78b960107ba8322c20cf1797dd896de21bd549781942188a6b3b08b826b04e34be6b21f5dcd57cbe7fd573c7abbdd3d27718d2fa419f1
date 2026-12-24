import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { context } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
// src/instrumentation.ts
/** @knipignore */
var LruMemoizerInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("lru-memoizer", [">=1.3 <4"], (moduleExports) => {
			const asyncMemoizer = function() {
				const origMemoizer = moduleExports.apply(this, arguments);
				return function() {
					const modifiedArguments = [...arguments];
					const origCallback = modifiedArguments.pop();
					const callbackWithContext = typeof origCallback === "function" ? context.bind(context.active(), origCallback) : origCallback;
					modifiedArguments.push(callbackWithContext);
					return origMemoizer.apply(this, modifiedArguments);
				};
			};
			asyncMemoizer.sync = moduleExports.sync;
			return asyncMemoizer;
		}, void 0)];
	}
};
export { LruMemoizerInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map