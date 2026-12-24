// src/internal/global-utils.ts
const GLOBAL_CONFIG_API_KEY = Symbol.for("io.opentelemetry.js.api.config");
const _global = globalThis;
/**
* Make a function which accepts a version integer and returns the instance of an API if the version
* is compatible, or a fallback version (usually NOOP) if it is not.
*
* @param requiredVersion Backwards compatibility version which is required to return the instance
* @param instance Instance which should be returned if the required version is compatible
* @param fallback Fallback instance, usually NOOP, which will be returned if the required version is not compatible
*/
function makeGetter(requiredVersion, instance, fallback) {
	return (version) => version === requiredVersion ? instance : fallback;
}
exports.GLOBAL_CONFIG_API_KEY = GLOBAL_CONFIG_API_KEY;
exports._global = _global;
exports.makeGetter = makeGetter;

//# sourceMappingURL=global-utils.cjs.map